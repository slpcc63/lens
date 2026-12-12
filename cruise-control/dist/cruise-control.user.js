// ==UserScript==
// @name         Cruise Control
// @namespace    cruise-control.local
// @version      2.3.0
// @description  Private map filters, favorites and match highlights. Works with Sniffies. Not affiliated with Sniffies.
// @match        https://sniffies.com/*
// @match        https://www.sniffies.com/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// @noframes
// ==/UserScript==

// Cruise Control 2.1.0 — page-side observer.
// This is the only part of Cruise Control that runs in the page's own JavaScript world.
// It reads copies of the responses the page already receives and hands the text
// to the extension's private side (filter.js). It makes no requests, never
// rewrites a response, and holds no settings, favorites or names.
(() => {
  'use strict';
  if (window.top !== window.self) return;
  const CHANNEL = 'cc-bridge-v1';
  const MAX_BYTES = 4 * 1024 * 1024;
  // Bound originals now, so later page changes to these globals do not affect Cruise Control.
  const dispatch = EventTarget.prototype.dispatchEvent.bind(document);
  const Custom = CustomEvent;
  // detail is always a string: "<kind>\n<payload text>". Strings cross between
  // the page world and the extension world unchanged.
  const send = (kind, text = '') => { try { dispatch(new Custom(CHANNEL, {detail: kind + '\n' + text})); } catch {} };

  function relevantURL(url) {
    try {
      const parsed = new URL(url, location.href);
      if (!/^(https:|wss:)$/.test(parsed.protocol)) return false;
      if (parsed.hostname !== 'sniffies.com' && !parsed.hostname.endsWith('.sniffies.com')) return false;
      return !/\/(?:auth(?:entication)?|account|password|chat|messages?|conversations?|payments?|billing|verification)(?:\/|$)/i.test(parsed.pathname);
    } catch { return false; }
  }
  function sendText(kind, text) {
    if (typeof text !== 'string') return;
    if (text.length > MAX_BYTES) { send('too-large'); return; }
    send(kind, text);
  }
  async function readResponse(response) {
    if (!/json/i.test(response.headers.get('content-type') || '')) return;
    if (Number(response.headers.get('content-length') || 0) > MAX_BYTES) { send('too-large'); return; }
    const copy = response.clone();
    if (!copy.body?.getReader) return;
    const reader = copy.body.getReader();
    const decoder = new TextDecoder();
    let text = '', size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) { send('too-large'); void reader.cancel().catch(() => {}); return; }
        text += decoder.decode(value, { stream: true });
      }
      sendText('fetch', text + decoder.decode());
    } finally { reader.releaseLock(); }
  }

  // fetch: pass the response through untouched; read a clone of JSON replies only.
  try {
    const originalFetch = window.fetch;
    if (typeof originalFetch === 'function') {
      window.fetch = function (...args) {
        return Reflect.apply(originalFetch, this, args).then(response => {
          if (relevantURL(response.url)) void readResponse(response).catch(() => {});
          return response;
        });
      };
    }
  } catch {}

  // XMLHttpRequest: add one load listener per request; nothing else changes.
  try {
    const originalOpen = XMLHttpRequest.prototype.open;
    const attached = new WeakSet();
    XMLHttpRequest.prototype.open = function (...args) {
      const result = Reflect.apply(originalOpen, this, args);
      if (!attached.has(this)) {
        attached.add(this);
        this.addEventListener('load', () => {
          try {
            if (!relevantURL(this.responseURL)) return;
            if (this.responseType === 'json') sendText('xhr', JSON.stringify(this.response));
            else if (!this.responseType || this.responseType === 'text') sendText('xhr', this.responseText);
          } catch {}
        });
      }
      return result;
    };
  } catch {}

  // WebSocket: listen to messages on Sniffies sockets; the socket itself is unchanged.
  try {
    const OriginalSocket = window.WebSocket;
    if (OriginalSocket) {
      window.WebSocket = new Proxy(OriginalSocket, {
        construct(target, args, newTarget) {
          const socket = Reflect.construct(target, args, newTarget);
          if (relevantURL(String(args[0]))) {
            const lost = () => send('presence-lost');
            socket.addEventListener('close', lost);
            socket.addEventListener('error', lost);
            socket.addEventListener('message', event => {
              try {
                if (typeof event.data === 'string') sendText('socket', event.data);
                else if (event.data instanceof Blob && event.data.size <= MAX_BYTES) void event.data.text().then(text => sendText('socket', text)).catch(() => {});
                else if (event.data instanceof ArrayBuffer && event.data.byteLength <= MAX_BYTES) sendText('socket', new TextDecoder().decode(event.data));
                else send('too-large');
              } catch {}
            });
          }
          return socket;
        }
      });
    }
  } catch {}
})();

// Cruise Control 2.3.0 — private local filtering and preference highlighting. Works with Sniffies.
(()=>{
'use strict';
function createComfortCore() {
  const own = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
  const normalize = value => String(value ?? '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
  const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{6,128}$/.test(value);
  const comfortOptions = [['alcohol','No Alcohol'],['cannabis','No Cannabis'],['tobacco','No Tobacco'],['poppers','No Poppers'],['pnp','No PNP'],['other','No Other Drugs'],['discuss',"Let's Discuss"]];
  const bodies = [['slim','Slim'],['athletic','Fit / athletic'],['muscular','Muscular'],['average','Average'],['stocky','Stocky'],['chubby','Chubby'],['large','Large']];
  const positions = [['side','Side'],['bottom-sub','Submissive bottom'],['bottom','Bottom'],['bottom-power','Power bottom'],['vers-bottom','Vers bottom'],['vers','Vers'],['vers-top','Vers top'],['top-sub','Passive top'],['top','Top'],['top-dom','Dom top']];
  // CC-001: 'now' stays valid so rules saved by 1.6 and earlier keep working,
  // but the picker offers Any time / Offline plus the three time windows.
  const activityOptions = [['now','Online now'],['10','Online within 10 minutes'],['30','Online within 30 minutes'],['60','Online within the last hour']];
  const activityChoices = [['any','Any time / offline'],['10','10 minutes'],['30','30 minutes'],['60','1 hour']];
  // CC-003..CC-009: profile attributes read from what Sniffies shows or sends.
  // Values are never hardcoded (except Location's approved Host / Travel); the
  // chips list what Cruise Control has actually seen. Titles are matched without "my ".
  const profileAttributes = [
    {key:'location',label:'Location',titles:['location','host / travel','host/travel','host or travel','hosting','can host'],fields:['hosting','hostortravel','hosttravel','canhost'],fixed:[['host','Host'],['travel','Travel']]},
    {key:'lookingfor',label:'Looking for',titles:['looking for'],fields:['lookingfor']},
    {key:'into',label:'Into',titles:['into',"i'm into",'im into'],fields:['into']},
    {key:'expression',label:'Expression',titles:['expression','expressions','gender expression'],fields:['expression','expressions','genderexpression']},
    {key:'fetishes',label:'Fetishes',titles:['fetishes','fetish'],fields:['fetishes','fetish']},
    {key:'kinks',label:'Kinks',titles:['kinks','kink'],fields:['kinks','kink']},
    {key:'interaction',label:'Interaction',titles:['interaction','interactions','interaction style'],fields:['interaction','interactions']}
  ];
  const attributeByKey = new Map(profileAttributes.map(a => [a.key,a]));
  // CC-010: chat history is a filter value, not message content.
  const chatChoices = [['any','Any'],['with','With history'],['without','Without history']];
  // 2.2: account fields read from the record (unverified field names) or the map pin's icons.
  const profileTypes = [['verified','Verified'],['anonymous','Anonymous'],['registered','Registered']];
  const ruleAttributes = [
    ...comfortOptions.map(([id,label]) => [`comfort:${id}`,label]),
    ...bodies.map(([id,label]) => [`body:${id}`,`Body: ${label}`]),
    ...positions.map(([id,label]) => [`position:${id}`,`Position: ${label}`]),
    ...activityOptions.map(([id,label]) => [`activity:${id}`,label]),
    ['chat:with','Chat history: with'],['chat:without','Chat history: without'],
    ...profileTypes.map(([id,label]) => [`ptype:${id}`,`Profile type: ${label}`]),
    ['visiting:yes','Visiting'],['visiting:no','Not visiting'],
    ['photo:yes','Has photo'],['photo:no','No photo']
  ];
  // "Looking For" -> "looking for"; "lookingFor"/"looking_for" -> "looking for".
  function valueKey(value) {
    const text = normalize(String(value ?? '').replace(/([a-z])([A-Z])/g,'$1 $2')).replace(/[’‘'"`]/g,'').replace(/[_:]+/g,' ').replace(/\s+/g,' ').trim();
    return text.length >= 1 && text.length <= 60 ? text : '';
  }
  // Sniffies groups some tags under categories shown on the left of its picker
  // (e.g. Fetishes: Body, Clothing, Underwear). A tag may arrive as "Body-Armpits"
  // or "Armpits"; both are the same option, listed under the Body section.
  const knownCategories = ['body','clothing','underwear'];
  const tagAliases = {'mutual play':'mutual'};
  const labelSink = [];
  function parseTag(raw, categories = knownCategories) {
    const text = String(raw ?? '').replace(/\s+/g,' ').trim();
    let category = '', rest = text;
    const m = text.match(/^([A-Za-z][A-Za-z ]{1,20}?)\s*[-:]\s*(.+)$/);
    if (m && categories.includes(m[1].toLowerCase())) { category = m[1].toLowerCase(); rest = m[2]; }
    let key = valueKey(rest.replace(/-/g,' '));
    key = tagAliases[key] || key;
    const label = rest.replace(/-/g,' ').replace(/\s+/g,' ').trim();
    return key ? {key,label:label.slice(0,60),category} : null;
  }
  const fieldKey = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g,'');
  function attributeForTitle(title) {
    const t = valueKey(title).replace(/^my /,'');
    if (!t) return null;
    return profileAttributes.find(a => a.titles.includes(t))?.key || null;
  }
  // Normalize, map Location to host/travel, and deduplicate. [] is explicitly empty.
  function attributeValues(key, values) {
    const attribute = attributeByKey.get(key);
    if (!attribute || !Array.isArray(values)) return null;
    const out = new Set();
    for (const raw of values) {
      if (typeof raw !== 'string') continue;
      const tag = parseTag(raw);
      const v = tag?.key;
      if (!v) continue;
      if (labelSink.length < 2000) labelSink.push({attribute:key,raw});
      if (attribute.fixed) {
        if (/\bhost/.test(v)) out.add('host');
        if (/\btravel/.test(v)) out.add('travel');
      } else out.add(v);
    }
    return [...out].sort();
  }
  function validAttributeRule(attribute) {
    const [kind,key,...rest] = String(attribute).split(':');
    if (kind !== 'attr' || !attributeByKey.has(key) || rest.length !== 1) return false;
    const value = rest[0];
    if (!value || valueKey(value) !== value || value.length > 60) return false;
    const fixed = attributeByKey.get(key).fixed;
    return !fixed || fixed.some(([id]) => id === value);
  }
  function chatStatusFromRecord(record) {
    for (const source of [record?.data,record]) {
      if (!source || typeof source !== 'object') continue;
      for (const name of Object.keys(source)) {
        const k = fieldKey(name);
        if (!['haschat','haschathistory','hasconversation','haschatted','chatted','hasmessaged','haschats','haschathist'].includes(k)) continue;
        if (source[name] === true) return 'present';
        if (source[name] === false) return 'absent';
      }
    }
    return undefined;
  }
  // DOM: only class tokens that name chat state explicitly count. A missing token is unknown, never "absent".
  function chatStatusFromTokens(tokens) {
    let status = 'unknown';
    for (const token of tokens) {
      const t = String(token).toLowerCase();
      if (/(^|[-_])(no|without|never)[-_]?(chat|chats|chatted|messages?|messaged|conversations?)([-_]|$)/.test(t)) return 'absent';
      if (/(^|[-_])(has[-_]?)?(chat|chats|chatted|chat[-_]history|messaged|conversation|conversations)([-_]|$)/.test(t)) status = 'present';
    }
    return status;
  }
  const ranges = { age:[18,120], height:[60,275], weight:[20,500], endowment:[1,50] };
  function defaults() {
    return { comfort:{pnp:'absent'}, units:'imperial', age:[null,null], height:[null,null], weight:[null,null], endowment:[null,null], bodies:[], positions:[], activity:'any', missing:'show' };
  }
  function sanitizeConfig(value) {
    const config = defaults();
    if (!value || typeof value !== 'object') return config;
    // Migrate the original checkbox while retaining all other saved preferences.
    if (value.comfort && typeof value.comfort === 'object' && !Array.isArray(value.comfort)) {
      config.comfort = {};
      for (const [id] of comfortOptions) if (['present','absent'].includes(value.comfort[id])) config.comfort[id] = value.comfort[id];
    } else if (value.noPnp === false) config.comfort = {};
    if (value.units === 'metric') config.units = 'metric';
    if (['any','now','10','30','60'].includes(value.activity)) config.activity = value.activity;
    if (value.missing === 'hide') config.missing = 'hide';
    for (const key of Object.keys(ranges)) {
      if (!Array.isArray(value[key]) || value[key].length !== 2) continue;
      const pair = value[key].map(n => typeof n === 'number' && Number.isFinite(n) && n >= ranges[key][0] && n <= ranges[key][1] ? n : null);
      if (pair[0] !== null && pair[1] !== null && pair[0] > pair[1]) continue;
      config[key] = pair;
    }
    for (const [key, options] of [['bodies', bodies], ['positions', positions]]) {
      if (Array.isArray(value[key])) config[key] = [...new Set(value[key].filter(v => options.some(([id]) => id === v)))];
    }
    return config;
  }
  function extended(record) {
    return record?.data?.profile?.extended ?? record?.publicProfile?.extended ?? record?.profile?.extended;
  }
  function comfortValues(record) {
    const e = extended(record);
    if (!own(e?.health, 'drugAbuse')) return undefined;
    const values = e.health.drugAbuse;
    if (values === null) return null;
    if (!Array.isArray(values) || values.some(value => typeof value !== 'string')) return null;
    return [...new Set(values.map(normalize))];
  }
  // Retained as a helper for the original field-specific adapter checks.
  function comfortValue(record) {
    const values = comfortValues(record);
    if (values === null && extended(record)?.health?.drugAbuse !== null) return undefined;
    return Array.isArray(values) ? values.includes('pnp') : values;
  }
  function displayComfort(labels) {
    const normalized = value => normalize(value).replace(/[’‘]/g,"'");
    const values = labels.map(label => comfortOptions.find(([,text]) => normalized(text) === normalized(label))?.[0]);
    return values.some(value => !value) ? null : [...new Set(values)];
  }
  function timestamp(value) {
    if (value === null || value === '' || value === undefined || typeof value === 'boolean') return null;
    const n = typeof value === 'number' ? (value < 1e11 ? value * 1000 : value) : typeof value === 'string' ? Date.parse(value) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  function profilePatch(record) {
    const patch = {}, e = extended(record);
    const rawProfiles = [record?.data?.profile, record?.publicProfile, record?.profile];
    if (rawProfiles.some(p => p && own(p,'extended') && p.extended === null)) {
      for (const key of ['comfort','age','height','weight','endowment','body','position']) patch[key] = null;
    }
    const comfort = comfortValues(record);
    if (comfort !== undefined) patch.comfort = comfort;
    for (const [field,key] of [['age','age'],['height','heightInCm'],['weight','weightInKg']]) {
      if (own(e?.stats,key)) {
        const n = e.stats[key];
        patch[field] = typeof n === 'number' && Number.isFinite(n) && n >= ranges[field][0] && n <= ranges[field][1] ? n : null;
      }
    }
    if (own(e?.stats,'endowment')) {
      const n = e.stats.endowment?.lengthInCm;
      if (e.stats.endowment === null || own(e.stats.endowment,'lengthInCm')) patch.endowment = typeof n === 'number' && Number.isFinite(n) && n >= 1 && n <= 50 ? n : null;
    }
    if (own(e?.stats,'body')) patch.body = bodies.some(([id]) => id === e.stats.body) ? e.stats.body : null;
    if (own(e?.sexuality,'attitude')) patch.position = positions.some(([id]) => id === e.sexuality.attitude) ? e.sexuality.attitude : null;
    for (const key of ['connectUpdateTime','disconnectTime']) {
      const source = own(record?.data,key) ? record.data : record;
      if (own(source,key)) { patch[key] = timestamp(source[key]); patch.presenceKnown = true; }
    }
    Object.assign(patch,attributePatch(e));
    if (rawProfiles.some(p => p && own(p,'extended') && p.extended === null)) for (const a of profileAttributes) patch['attr_'+a.key] = null;
    const chat = chatStatusFromRecord(record);
    if (chat) patch.chat = chat;
    Object.assign(patch,accountPatch(record));
    return patch;
  }
  // Profile type, visiting and photo from the record. Field names are guesses
  // (unverified on live Sniffies); only explicit booleans or strings count.
  function accountPatch(record) {
    const patch = {};
    const sources = [record,record?.data,record?.data?.profile,record?.publicProfile,record?.profile].filter(s => s && typeof s === 'object');
    let verified, anonymous, type;
    for (const source of sources) for (const name of Object.keys(source)) {
      const k = fieldKey(name), v = source[name];
      if (['isverified','verified','idverified','isidverified'].includes(k) && typeof v === 'boolean') verified ??= v;
      else if (['isanonymous','anonymous','isanon','anon','anonymousmode'].includes(k) && typeof v === 'boolean') anonymous ??= v;
      else if (['accounttype','usertype','profiletype','membertype'].includes(k) && typeof v === 'string') {
        const t = normalize(v);
        type ??= /verif/.test(t) ? 'verified' : /anon/.test(t) ? 'anonymous' : /regist|member|basic|standard/.test(t) ? 'registered' : undefined;
      }
      else if (['isvisiting','visiting','isvisitor','visitor','istraveling','istravelling','travelmode','intravelmode'].includes(k) && typeof v === 'boolean') patch.visiting ??= v;
      else if (['hasphoto','hasphotos','hasprofilephoto','hasprofileimage','hasavatar','hasprimaryphoto'].includes(k) && typeof v === 'boolean') patch.photo ??= v;
      else if (['primaryphoto','profilephoto','profileimage','avatar','avatarurl','primaryimage','mainphoto'].includes(k)) {
        if (v === null || v === '') patch.photo ??= false;
        else if (typeof v === 'string' || (typeof v === 'object' && !Array.isArray(v))) patch.photo ??= true;
      }
    }
    if (type) patch.ptype = type;
    else if (verified === true) patch.ptype = 'verified';
    else if (anonymous === true) patch.ptype = 'anonymous';
    else if (verified === false && anonymous === false) patch.ptype = 'registered';
    return patch;
  }
  // Map pin icons (globe = visiting, mask = anonymous, check = verified, orange
  // house = hosting). Names come from classes, test ids, alt text and image file
  // names; which ones Sniffies uses is unverified.
  function pinSignals(tokens) {
    const out = {};
    for (const token of tokens) {
      const t = String(token).toLowerCase();
      if (/globe|visit/.test(t)) out.visiting = true;
      if (/mask|anon/.test(t)) out.anonymous = true;
      if (/verif|check[-_]?mark|badge[-_]?check/.test(t)) out.verified = true;
      if (/(^|[-_ /])(host|hosting|can[-_]?host|house|home)([-_ .]|$)/.test(t)) out.host = true;
      if (/(^|[-_ /])(travel|travels|traveling|can[-_]?travel|car)([-_ .]|$)/.test(t)) out.travel = true;
      if (/no[-_]?photo|placeholder|silhouette|default[-_]?(avatar|photo|image)|avatar[-_]?(empty|blank|default)/.test(t)) out.noPhoto = true;
    }
    return out;
  }
  // Looks for the attribute fields by name inside the profile's extended data
  // (two levels deep). Field names are unverified guesses; the DOM rows are the
  // primary source. Arrays of strings only; [] means explicitly empty, null unknown.
  function attributePatch(e) {
    const patch = {};
    if (!e || typeof e !== 'object') return patch;
    const skip = new Set(['health','stats','images','photos','files','messages','conversations']);
    const visit = (obj, depth) => {
      for (const name of Object.keys(obj)) {
        const value = obj[name], k = fieldKey(name);
        const attribute = profileAttributes.find(a => a.fields.includes(k));
        if (attribute) {
          const list = typeof value === 'string' ? [value] : value;
          if (list === null) patch['attr_'+attribute.key] = null;
          else if (Array.isArray(list)) patch['attr_'+attribute.key] = list.every(item => typeof item === 'string') ? attributeValues(attribute.key,list) : null;
          continue;
        }
        if (depth < 2 && value && typeof value === 'object' && !Array.isArray(value) && !skip.has(name)) visit(value,depth+1);
      }
    };
    visit(e,0);
    return patch;
  }
  function recordsFrom(payload, now = Date.now()) {
    const facts = new Map(), stack = [{value:payload,depth:0}], seen = new WeakSet();
    const skip = new Set(['profile','publicProfile','health','images','photos','files','messages','message','conversations','conversation','body','account','credentials','options']);
    let visited = 0;
    while (stack.length && visited++ < 30000) {
      const {value,depth} = stack.pop();
      if (!value || typeof value !== 'object' || seen.has(value) || depth > 12) continue;
      seen.add(value);
      if (validId(value._id)) {
        const patch = profilePatch(value);
        if (Object.keys(patch).length) facts.set(value._id, {...facts.get(value._id), ...patch});
      }
      if (Array.isArray(value)) {
        for (let i = Math.min(value.length,20000)-1; i >= 0; i--) stack.push({value:value[i],depth:depth+1});
      } else for (const key of Object.keys(value)) if (!skip.has(key) && value[key] && typeof value[key] === 'object') stack.push({value:value[key],depth:depth+1});
    }
    // Actual Sniffies event envelope: { eventName, data }. The app stamps these events on arrival.
    if (['userAwake','userJoined','userDisconnected'].includes(payload?.eventName)) {
      const id = typeof payload.data === 'string' ? payload.data : payload.data?._id;
      if (validId(id)) {
        const patch = {connectUpdateTime:now, presenceKnown:true};
        if (payload.eventName === 'userDisconnected') patch.disconnectTime = now;
        facts.set(id, {...facts.get(id), ...patch});
      }
    }
    return facts;
  }
  function presence(data, now) {
    const sane = value => typeof value === 'number' && Number.isFinite(value) && value <= now + 60000 && value > 0 ? value : null;
    const connect = sane(data.connectUpdateTime), disconnect = sane(data.disconnectTime);
    const lastSeen = Math.max(connect || 0, disconnect || 0) || null;
    const future = [data.connectUpdateTime,data.disconnectTime].some(v => typeof v === 'number' && v > now + 60000);
    const online = future || data.presenceKnown === false || !lastSeen ? null : connect !== null && connect > (disconnect || 0);
    return {online,lastSeen};
  }
  function evaluate(data = {}, config = defaults(), now = Date.now()) {
    const missing = [], reasons = [];
    const test = (name,value,passes) => { if (value === null || value === undefined) missing.push(name); else if (!passes(value)) reasons.push(name); };
    for (const [id,label] of comfortOptions) {
      const rule = config.comfort?.[id];
      if (!['present','absent'].includes(rule)) continue;
      const selected = Array.isArray(data.comfort) ? data.comfort.includes(id) : null;
      test(label,selected,value => rule === 'present' ? value : !value);
    }
    for (const key of Object.keys(ranges)) {
      const [min,max] = config[key];
      if (min !== null || max !== null) test(key,data[key],v => (min === null || v >= min) && (max === null || v <= max));
    }
    if (config.bodies.length) test('body type',data.body,v => config.bodies.includes(v));
    if (config.positions.length) test('position',data.position,v => config.positions.some(selected => matchesPosition(selected,v)));
    if (config.activity !== 'any') {
      const {online,lastSeen} = presence(data,now);
      let passes = online;
      if (config.activity !== 'now' && online !== true) {
        if (lastSeen !== null && Math.max(0,now-lastSeen) <= Number(config.activity)*60000) passes = true;
        else if (online !== false) passes = null;
      }
      test('activity',passes,Boolean);
    }
    return { hide:reasons.length > 0 || (config.missing === 'hide' && missing.length > 0), missing, reasons };
  }
  function matchesPosition(selected, actual) {
    if (!positions.some(([id]) => id === actual)) return false;
    if (['bottom','bottom-sub','bottom-power'].includes(selected)) return ['bottom','bottom-sub','bottom-power','vers-bottom'].includes(actual);
    if (['top','top-sub','top-dom'].includes(selected)) return ['top','top-sub','top-dom','vers-top'].includes(actual);
    return selected === actual;
  }
  // Read only the site's dedicated icon labels, never emoji in names or bios.
  function positionFromIcons(labels) {
    const tags = new Set(labels);
    const groups = [];
    if (tags.has('bottom-icon')) groups.push(tags.has('vers-bottom-icon') ? 'vers-bottom' : 'bottom');
    if (tags.has('top-icon')) groups.push(tags.has('vers-top-icon') ? 'vers-top' : 'top');
    if (tags.has('vers-icon')) groups.push('vers');
    if (tags.has('side-icon')) groups.push('side');
    if (tags.has('vers-bottom-icon') && !tags.has('bottom-icon') || tags.has('vers-top-icon') && !tags.has('top-icon')) return null;
    return groups.length === 1 ? groups[0] : null;
  }
  function sanitizeFavorites(value) {
    if (!Array.isArray(value)) return [];
    const result = new Map();
    for (const item of value.slice(0,500)) {
      if (!validId(item?.id) || typeof item.name !== 'string') continue;
      const name = item.name.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,80);
      if (!name) continue;
      const favorite = {id:item.id,name};
      if (typeof item.url === 'string' && profilePath(item.url,item.id)) favorite.url = profilePath(item.url,item.id);
      for (const key of ['createdAt','updatedAt']) if (typeof item[key] === 'string' && item[key].length <= 40) favorite[key] = item[key];
      result.set(item.id,favorite);
    }
    return [...result.values()];
  }
  function profilePath(value, expectedId) {
    if (typeof value !== 'string') return null;
    try {
      const url = new URL(value,'https://sniffies.com/');
      if (url.origin !== 'https://sniffies.com') return null;
      const match = url.pathname.match(/^\/profile\/([a-zA-Z0-9_-]{6,128})\/?$/);
      if (!match || expectedId && match[1] !== expectedId) return null;
      return `/profile/${match[1]}`;
    } catch { return null; }
  }
  function routeProfileId(pathname) {
    const match = String(pathname || '').match(/^\/profile\/([a-zA-Z0-9_-]{6,128})(?:\/|$)/);
    return match && match[1] !== 'me' ? match[1] : null;
  }
  function sanitizeRuleGroups(value) {
    const valid = new Set(ruleAttributes.map(([id]) => id));
    const groups = {filters:[],top:[],bottom:[]};
    if (!value || typeof value !== 'object') return groups;
    for (const key of Object.keys(groups)) {
      if (!Array.isArray(value[key])) continue;
      const seen = new Set();
      for (let item of value[key].slice(0,300)) {
        if (item && typeof item.attribute === 'string' && item.attribute.startsWith('attr:')) {
          const [,key,...value] = item.attribute.split(':');
          const tag = parseTag(value.join(':'));
          if (tag) item = {condition:item.condition,attribute:`attr:${key}:${tag.key}`};
        }
        if (!item || !['has','not'].includes(item.condition) || !(valid.has(item.attribute) || validAttributeRule(item.attribute))) continue;
        const id = `${item.condition}:${item.attribute}`;
        if (!seen.has(id)) { seen.add(id); groups[key].push({condition:item.condition,attribute:item.attribute}); }
      }
    }
    return groups;
  }
  function rulesFromConfig(config) {
    const rules = [];
    for (const [id] of comfortOptions) if (['present','absent'].includes(config.comfort?.[id])) rules.push({condition:config.comfort[id] === 'present' ? 'has' : 'not',attribute:`comfort:${id}`});
    for (const id of config.bodies || []) rules.push({condition:'has',attribute:`body:${id}`});
    for (const id of config.positions || []) rules.push({condition:'has',attribute:`position:${id}`});
    if (config.activity && config.activity !== 'any') rules.push({condition:'has',attribute:`activity:${config.activity}`});
    return sanitizeRuleGroups({filters:rules}).filters;
  }
  function ruleDomain(attribute) {
    const [kind,id] = String(attribute).split(':');
    return kind === 'comfort' || kind === 'attr' ? `${kind}:${id}` : kind;
  }
  function ruleValue(data, attribute, now = Date.now()) {
    const [kind,id] = String(attribute).split(':');
    if (kind === 'comfort') return Array.isArray(data?.comfort) ? data.comfort.includes(id) : null;
    if (kind === 'body') return data?.body == null ? null : data.body === id;
    if (kind === 'position') return data?.position == null ? null : matchesPosition(id,data.position);
    if (kind === 'attr') {
      const values = data?.['attr_'+id], wanted = String(attribute).split(':').slice(2).join(':');
      return Array.isArray(values) ? values.includes(wanted) : null;
    }
    if (kind === 'ptype') return data?.ptype == null ? null : data.ptype === id;
    if (kind === 'visiting' || kind === 'photo') { const v = data?.[kind]; return typeof v !== 'boolean' ? null : id === 'yes' ? v : !v; }
    if (kind === 'chat') {
      const status = data?.chat;
      if (status !== 'present' && status !== 'absent') return null; // unknown is never "no history"
      return id === 'with' ? status === 'present' : status === 'absent';
    }
    if (kind === 'activity') {
      const {online,lastSeen} = presence(data || {},now);
      if (id === 'now') return online;
      if (!['10','30','60'].includes(id)) return null;
      if (online === true) return true;
      if (lastSeen !== null) return Math.max(0,now-lastSeen) <= Number(id)*60000;
      return null;
    }
    return null;
  }
  function ruleMatches(data,rule,now = Date.now()) {
    const value = ruleValue(data,rule.attribute,now);
    return value === null ? null : rule.condition === 'has' ? value : !value;
  }
  function evaluateRuleSet(data,rules,now = Date.now(),missingPolicy = 'show') {
    const groups = new Map();
    for (const rule of rules || []) {
      const domain = ruleDomain(rule.attribute), group = groups.get(domain) || {has:[],not:[]};
      group[rule.condition].push(ruleMatches(data,rule,now)); groups.set(domain,group);
    }
    const missing = [], reasons = [];
    for (const [domain,group] of groups) {
      if (group.has.length) {
        if (group.has.some(Boolean)) {}
        else if (group.has.some(value => value === null)) missing.push(domain);
        else reasons.push(domain);
      }
      if (group.not.length) {
        if (group.not.some(value => value === false)) reasons.push(domain);
        else if (group.not.some(value => value === null)) missing.push(domain);
      }
    }
    return {hide:reasons.length > 0 || missingPolicy === 'hide' && missing.length > 0,missing:[...new Set(missing)],reasons:[...new Set(reasons)]};
  }
  function scoreRules(data,rules,now = Date.now()) {
    // Existing rules score one point each (unchanged). New chip groups (attr:*)
    // score one point per group, matched when any selected value matches (OR).
    let total = 0, matched = 0;
    const groups = new Map();
    for (const rule of rules || []) {
      // 2.2: every multi-choice "has" group (body, position, profile type...) is one point, like attr groups.
      if (rule.condition === 'has' && !rule.attribute.startsWith('comfort:')) { const d = ruleDomain(rule.attribute); groups.set(d,(groups.get(d) || false) || ruleMatches(data,rule,now) === true); continue; }
      if (rule.attribute.startsWith('attr:')) { const d = 'not:'+rule.attribute; groups.set(d,ruleMatches(data,rule,now) === true); continue; }
      total++;
      if (ruleMatches(data,rule,now) === true) matched++;
    }
    for (const ok of groups.values()) { total++; if (ok) matched++; }
    const percentage = total ? matched/total*100 : 0;
    return {matched,total,percentage,qualifies:total > 0 && percentage > 75};
  }
  function scoreRanges(data,config) {
    let matched = 0, total = 0;
    for (const field of Object.keys(ranges)) {
      const range = config?.[field] || [null,null];
      if (range[0] === null && range[1] === null) continue;
      total++;
      const value = data?.[field];
      if (value != null && (range[0] === null || value >= range[0]) && (range[1] === null || value <= range[1])) matched++;
    }
    const percentage = total ? matched/total*100 : 0;
    return {matched,total,percentage,qualifies:total > 0 && percentage > 75};
  }
  function combineScores(...scores) {
    const matched = scores.reduce((sum,score) => sum+(score?.matched || 0),0);
    const total = scores.reduce((sum,score) => sum+(score?.total || 0),0);
    const percentage = total ? matched/total*100 : 0;
    return {matched,total,percentage,qualifies:total > 0 && percentage > 75};
  }
  function toCanonical(field, value, units, quantize = true) {
    const text = normalize(value);
    if (!text) return null;
    let n;
    if (field === 'height' && units === 'imperial') {
      const feet = text.match(/^(\d+)\s*(?:'|′|ft|:)\s*(\d+(?:\.\d+)?)?\s*(?:"|″|in)?$/);
      if (feet) {
        const inches = Number(feet[2] || 0);
        if (inches >= 12) throw new Error('Use inches from 0 to less than 12 after feet.');
        n = Number(feet[1])*12 + inches;
      } else {
        const inches = text.match(/^(\d+(?:\.\d+)?)\s*(?:in|"|″)?$/);
        if (!inches) throw new Error('Enter height as 5\'9" or total inches, such as 69.');
        n = Number(inches[1]);
      }
    } else {
      if (!/^\d+(?:\.\d+)?$/.test(text)) throw new Error('Enter a positive number or leave the box blank.');
      n = Number(text);
    }
    if (field === 'age' && !Number.isInteger(n)) throw new Error('Enter age in whole years.');
    // Sniffies stores imperial selections rounded to whole cm / kg.
    if (units === 'imperial' && field !== 'age') {
      n *= field === 'weight' ? 0.45359237 : 2.54;
      // Height and weight mirror Sniffies' whole-unit storage. Keep endowment
      // precise so an entered inch value does not visibly change after saving.
      if (quantize && field !== 'endowment') n = Math.round(n);
    }
    const [lo,hi] = ranges[field];
    if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(field === 'age' ? 'Age must be between 18 and 120.' : 'That value is outside the supported range.');
    return n;
  }
  function displayValue(field, n, units) {
    if (n === null || n === undefined) return '';
    if (units === 'metric' || field === 'age') return String(n);
    const value = n / (field === 'weight' ? 0.45359237 : 2.54);
    if (field === 'height') {
      const feet = Math.floor(value/12), inches = Math.round((value-feet*12)*100)/100;
      return inches >= 12 ? `${feet+1}'0"` : `${feet}'${inches}"`;
    }
    return String(Math.round(value*100)/100);
  }
  function displayPatch(fields) {
    const patch = {};
    const set = (field, n) => { if (Number.isFinite(n) && n >= ranges[field][0] && n <= ranges[field][1]) patch[field] = n; };
    const age = normalize(fields.age).match(/^(\d+)\s*\+?$/);
    if (age) set('age',Number(age[1]));
    const height = normalize(fields.height).replace(/\s*\+$/,'');
    const cm = height.match(/^(\d+(?:\.\d+)?)\s*cm$/);
    if (cm) set('height',Number(cm[1]));
    else if (height && /['′]|ft/.test(height)) { try { set('height',toCanonical('height',height,'imperial')); } catch {} }
    const weight = normalize(fields.weight).match(/^(\d+(?:\.\d+)?)\s*(kg|lbs?)\s*\+?$/);
    if (weight) set('weight',weight[2] === 'kg' ? Number(weight[1]) : Math.round(Number(weight[1])*0.45359237));
    const endowment = normalize(fields.endowment).match(/^(\d+(?:\.\d+)?)\s*(cm|in|"|″)(?:\s*\+)?(?:\s+(?:un)?cut)?$/);
    if (endowment) set('endowment',endowment[2] === 'cm' ? Number(endowment[1]) : Math.round(Number(endowment[1])*2.54));
    const body = normalize(fields.body);
    const bodyValue = body === 'fit' || body === 'athletic' ? 'athletic' : bodies.find(([id,label]) => normalize(label) === body)?.[0];
    if (bodyValue) patch.body = bodyValue;
    const position = normalize(fields.position);
    const positionValue = position === 'dom top (breeder)' ? 'top-dom' : positions.find(([id,label]) => normalize(label) === position)?.[0];
    if (positionValue) patch.position = positionValue;
    return patch;
  }
  function parsePayload(text) {
    if (typeof text !== 'string' || text.length > 4*1024*1024) return null;
    const input = text.trim().replace(/^\d+(?=[\[{])/,'');
    if (input[0] !== '[' && input[0] !== '{') return null;
    try { return JSON.parse(input); } catch { return null; }
  }
  function isSniffiesURL(value, base = 'https://sniffies.com/') {
    try { const url = new URL(value,base);return /^(https:|wss:)$/.test(url.protocol) && (url.hostname === 'sniffies.com' || url.hostname.endsWith('.sniffies.com')); } catch { return false; }
  }
  const drainLabels = () => labelSink.splice(0);
  return {profileTypes,pinSignals,accountPatch,parseTag,drainLabels,knownCategories,valueKey,attributeForTitle,attributeValues,validAttributeRule,profileAttributes,attributeByKey,activityChoices,chatChoices,chatStatusFromTokens,chatStatusFromRecord,attributePatch,normalize,validId,comfortOptions,comfortValues,displayComfort,bodies,positions,activityOptions,ruleAttributes,ranges,defaults,sanitizeConfig,sanitizeFavorites,profilePath,routeProfileId,sanitizeRuleGroups,rulesFromConfig,ruleValue,ruleMatches,evaluateRuleSet,scoreRules,scoreRanges,combineScores,comfortValue,profilePatch,recordsFrom,presence,evaluate,matchesPosition,positionFromIcons,toCanonical,displayValue,displayPatch,parsePayload,isSniffiesURL};
}


const CC_ICONS={"filter":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj4KPGRlZnM+PGxpbmVhckdyYWRpZW50IGlkPSJnIiB4MT0iMCIgeTE9IjEiIHgyPSIxIiB5Mj0iMCI+PHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjMjJEM0VFIi8+PHN0b3Agb2Zmc2V0PSIwLjUiIHN0b3AtY29sb3I9IiMzQjgyRjYiLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiNBODU1RjciLz48L2xpbmVhckdyYWRpZW50PjxsaW5lYXJHcmFkaWVudCBpZD0iYmciIHgxPSIwIiB5MT0iMCIgeDI9IjAiIHkyPSIxIj48c3RvcCBvZmZzZXQ9IjAiIHN0b3AtY29sb3I9IiMxQTIyNDciLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiMwQjEwMjMiLz48L2xpbmVhckdyYWRpZW50PjwvZGVmcz4KPHJlY3QgeD0iMiIgeT0iMiIgd2lkdGg9Ijk2IiBoZWlnaHQ9Ijk2IiByeD0iMjQiIGZpbGw9InVybCgjYmcpIi8+CjxwYXRoIGQ9Ik0yNS45NiA3OC4wNCBBMzQgMzQgMCAxIDEgNzQuMDQgNzguMDQiIGZpbGw9Im5vbmUiIHN0cm9rZT0idXJsKCNnKSIgc3Ryb2tlLXdpZHRoPSIxNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8+CjxsaW5lIHgxPSI1MCIgeTE9IjU0IiB4Mj0iNjMuNTAiIHkyPSIzMC42MiIgc3Ryb2tlPSIjZmZmIiBzdHJva2Utd2lkdGg9IjEwIiBzdHJva2UtbGluZWNhcD0icm91bmQiLz4KPGNpcmNsZSBjeD0iNTAiIGN5PSI1NCIgcj0iMTAiIGZpbGw9IiNGRkI1NDciLz4KPC9zdmc+","settings":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjRThFQ0Y4IiBzdHJva2Utd2lkdGg9IjIuMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48Y2lyY2xlIGN4PSIxMiIgY3k9IjEyIiByPSI2LjIiLz48Y2lyY2xlIGN4PSIxMiIgY3k9IjEyIiByPSIyLjQiLz48bGluZSB4MT0iMTguNTAiIHkxPSIxMi4wMCIgeDI9IjIxLjUwIiB5Mj0iMTIuMDAiIHN0cm9rZS13aWR0aD0iMyIvPjxsaW5lIHgxPSIxNi42MCIgeTE9IjE2LjYwIiB4Mj0iMTguNzIiIHkyPSIxOC43MiIgc3Ryb2tlLXdpZHRoPSIzIi8+PGxpbmUgeDE9IjEyLjAwIiB5MT0iMTguNTAiIHgyPSIxMi4wMCIgeTI9IjIxLjUwIiBzdHJva2Utd2lkdGg9IjMiLz48bGluZSB4MT0iNy40MCIgeTE9IjE2LjYwIiB4Mj0iNS4yOCIgeTI9IjE4LjcyIiBzdHJva2Utd2lkdGg9IjMiLz48bGluZSB4MT0iNS41MCIgeTE9IjEyLjAwIiB4Mj0iMi41MCIgeTI9IjEyLjAwIiBzdHJva2Utd2lkdGg9IjMiLz48bGluZSB4MT0iNy40MCIgeTE9IjcuNDAiIHgyPSI1LjI4IiB5Mj0iNS4yOCIgc3Ryb2tlLXdpZHRoPSIzIi8+PGxpbmUgeDE9IjEyLjAwIiB5MT0iNS41MCIgeDI9IjEyLjAwIiB5Mj0iMi41MCIgc3Ryb2tlLXdpZHRoPSIzIi8+PGxpbmUgeDE9IjE2LjYwIiB5MT0iNy40MCIgeDI9IjE4LjcyIiB5Mj0iNS4yOCIgc3Ryb2tlLXdpZHRoPSIzIi8+PC9zdmc+","help":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjRThFQ0Y4IiBzdHJva2Utd2lkdGg9IjIuMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48Y2lyY2xlIGN4PSIxMiIgY3k9IjEyIiByPSI5LjUiLz48cGF0aCBkPSJNOS4zIDkuM2EyLjggMi44IDAgMSAxIDMuOSAyLjZjLS44LjQtMS4yIDEtMS4yIDEuOXYuNCIvPjxjaXJjbGUgY3g9IjEyIiBjeT0iMTcuMiIgcj0iLjQiIGZpbGw9IiNFOEVDRjgiLz48L3N2Zz4=","close":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjRThFQ0Y4IiBzdHJva2Utd2lkdGg9IjIuMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48cGF0aCBkPSJNNiA2bDEyIDEyTTE4IDZMNiAxOCIvPjwvc3ZnPg==","pause":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjMjJEM0VFIiBzdHJva2Utd2lkdGg9IjIuMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48cGF0aCBkPSJNOSA2djEyTTE1IDZ2MTIiLz48L3N2Zz4=","play":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjRkZCNTQ3IiBzdHJva2Utd2lkdGg9IjIuMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48cGF0aCBkPSJNOCA1LjV2MTNsMTAuNS02LjV6IiBmaWxsPSIjRkZCNTQ3Ii8+PC9zdmc+","check":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjMjJEM0VFIiBzdHJva2Utd2lkdGg9IjIuMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48cGF0aCBkPSJNNSAxMi41bDQuNSA0LjVMMTkgNy41Ii8+PC9zdmc+","refresh":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjRThFQ0Y4IiBzdHJva2Utd2lkdGg9IjIuMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48cGF0aCBkPSJNMTkgMTJhNyA3IDAgMSAxLTIuMDUtNC45NU0xOSA1djRoLTQiLz48L3N2Zz4=","add":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjMjJEM0VFIiBzdHJva2Utd2lkdGg9IjIuMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48cGF0aCBkPSJNMTIgNnYxMk02IDEyaDEyIi8+PC9zdmc+","remove":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjRkY4RkEzIiBzdHJva2Utd2lkdGg9IjIuMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48cGF0aCBkPSJNNiAxMmgxMiIvPjwvc3ZnPg=="};
const CC_FAVORITE_ICONS={"inactive":"data:image/png;base64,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","active":"data:image/png;base64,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","activeSource":"Cruise Control design; replace icons/favorite/favorite-active.png if the original crystalline star turns up"};
// Private storage. Settings, rules, favorites and friend names live in
// chrome.storage.local, which Sniffies' own scripts cannot read. This file runs
// in the extension's isolated world; only bridge.js runs in the page's world.
const STORE_KEYS = [
  'sniffies-comfort-filter.enabled.v1',
  'sniffies-comfort-filter.settings.v2',
  'sniffies-comfort-filter.rules.v1',
  'sniffies-comfort-filter.preference-ranges.v1',
  'sniffies-comfort-filter.favorites.v1',
  'sniffies-comfort-filter.button-position.v1',
  'sniffies-comfort-filter.attribute-values.v1',
  'sniffies-comfort-filter.attribute-values.v2',
  'sniffies-comfort-filter.match-threshold.v1',
  'sniffies-comfort-filter.form-builder.v1'
];
const storeCache = new Map();
const storeListeners = [];
// The Safari userscript build has no extension storage; there it falls back to
// the page's localStorage (as Lens 1.5 did), which Sniffies' scripts can read.
const pageStorage = typeof chrome === 'undefined' || !chrome?.storage?.local;
const area = pageStorage ? {
  set(items) { for (const [k,v] of Object.entries(items)) localStorage.setItem(k,v); return Promise.resolve(); },
  remove(key) { localStorage.removeItem(key); return Promise.resolve(); }
} : chrome.storage.local;
// Same synchronous shape as localStorage, so the rest of Cruise Control reads it the same way.
const store = {
  getItem(key) { return storeCache.has(key) ? storeCache.get(key) : null; },
  setItem(key, value) {
    value = String(value);
    storeCache.set(key, value);
    try { area.set({[key]: value}).catch(() => {}); } catch {}
  },
  removeItem(key) {
    storeCache.delete(key);
    try { area.remove(key).catch(() => {}); } catch {}
  }
};
// Changes made in another tab arrive here, like the old 'storage' event did.
function onStoreChange(listener) { storeListeners.push(listener); }
let bridgeHandler = detail => { if (pendingBridge.length < 200) pendingBridge.push(detail); };
const pendingBridge = [];
async function loadStore() {
  if (pageStorage) {
    for (const key of STORE_KEYS) { try { const v = localStorage.getItem(key); if (v !== null) storeCache.set(key, v); } catch {} }
    window.addEventListener('storage', event => {
      if (event.key !== null && !STORE_KEYS.includes(event.key)) return;
      const keys = event.key === null ? STORE_KEYS : [event.key];
      for (const key of keys) {
        const newValue = event.key === null ? null : event.newValue;
        if (newValue === null) storeCache.delete(key); else storeCache.set(key, newValue);
        for (const listener of storeListeners) { try { listener({key, newValue}); } catch {} }
      }
    });
    return;
  }
  const saved = await chrome.storage.local.get(STORE_KEYS);
  const moved = {};
  for (const key of STORE_KEYS) {
    if (typeof saved[key] === 'string') { storeCache.set(key, saved[key]); continue; }
    // One-time move from versions 1.5 and earlier, which kept these in the page's localStorage.
    try {
      const old = localStorage.getItem(key);
      if (old !== null) { storeCache.set(key, old); moved[key] = old; }
    } catch {}
  }
  if (Object.keys(moved).length) await chrome.storage.local.set(moved);
  // Remove the old copies from the page's storage once they are safely moved.
  for (const key of STORE_KEYS) { try { localStorage.removeItem(key); } catch {} }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, change] of Object.entries(changes)) {
      if (!STORE_KEYS.includes(key)) continue;
      const newValue = typeof change.newValue === 'string' ? change.newValue : null;
      if (newValue === store.getItem(key)) continue; // This tab's own write.
      if (newValue === null) storeCache.delete(key); else storeCache.set(key, newValue);
      for (const listener of storeListeners) { try { listener({key, newValue}); } catch {} }
    }
  });
}

const runCruiseControl = () => {
  if (document.getElementById('scf-controls-v1')) return;
  const core = createComfortCore();
  const PREF = 'sniffies-comfort-filter.enabled.v1';
  const SETTINGS = 'sniffies-comfort-filter.settings.v2';
  const MAX_BYTES = 4 * 1024 * 1024, MAX_RECORDS = 10000, MAX_AGE_MS = 2 * 60 * 60 * 1000;
  const markers = '.marker-container.user[id], [data-testid="markerUserContainer"][id], app-cruisers-carousel app-cruiser-card [data-testid="cruiserCard"][id]';
  const profileRoots = 'app-profile [id^="profile-"]';
  const diagnostics = {fetch:0, xhr:0, socket:0, tooLarge:0};
  const networkIds = new Set();
  const known = new Map(); // Only selected stats and presence times, in this tab's memory.
  let enabled = true, config = core.defaults();
  let host, shadow, style, timer, observer, activityTimer;
  let panelOpen = false, networkSeen = false, displayedUnits = 'imperial';
  try { enabled = store.getItem(PREF) !== 'false'; config = core.sanitizeConfig(JSON.parse(store.getItem(SETTINGS))); } catch {}
  function note(id, patch) {
    if (!core.validId(id) || !patch || typeof patch !== 'object') return;
    const entry = known.get(id) || {values:{},seen:{}};
    for (const [key,value] of Object.entries(patch)) {
      // A delayed snapshot must not undo a more recent connection/disconnection event.
      if (['connectUpdateTime','disconnectTime'].includes(key) && typeof entry.values[key] === 'number' && (value === null || value < entry.values[key])) continue;
      entry.values[key] = value; entry.seen[key] = Date.now();
    }
    known.delete(id); known.set(id,entry);
    while (known.size > MAX_RECORDS) known.delete(known.keys().next().value);
  }
  function receive(payload) {
    try {
      const facts = core.recordsFrom(payload);
      if (!facts.size) return;
      networkSeen = true;
      for (const [id,patch] of facts) { note(id,patch); networkIds.add(id); }
      learnNetworkValues();
      while (networkIds.size > MAX_RECORDS) networkIds.delete(networkIds.values().next().value);
      schedule();
    } catch {}
  }
  function invalidatePresence() {
    for (const entry of known.values()) entry.values.presenceKnown = false;
    schedule();
  }

  function receiveText(text) {
    if (typeof text === 'string' && text.length > MAX_BYTES) { diagnostics.tooLarge++; schedule(); return; }
    const payload = core.parsePayload(text);
    if (payload) receive(payload);
  }
  // Profile data arrives from bridge.js, the small page-side observer.
  // Settings, favorites and names stay on this side, in extension storage.
  function receiveBridge(detail) {
    if (typeof detail !== 'string') return;
    const cut = detail.indexOf('\n'), kind = cut < 0 ? detail : detail.slice(0,cut), text = cut < 0 ? '' : detail.slice(cut+1);
    if (kind === 'presence-lost') { invalidatePresence(); return; }
    if (kind === 'too-large') { diagnostics.tooLarge++; schedule(); return; }
    if (!['fetch','xhr','socket'].includes(kind)) return;
    diagnostics[kind]++; schedule();
    receiveText(text);
  }



  function enableMovingButton() {
    const key = 'sniffies-comfort-filter.button-position.v1';
    const chip = shadow.getElementById('chip'), panel = shadow.getElementById('panel');
    const insets = shadow.getElementById('safe-area');
    let position = null, drag = null, suppressClick = false;
    try {
      const saved = JSON.parse(store.getItem(key));
      if (saved && [saved.x,saved.y].every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)) position = saved;
    } catch {}
    const clamp = (n,min,max) => Math.max(min,Math.min(Math.max(min,max),n));
    function bounds() {
      const view = window.visualViewport;
      const safe = getComputedStyle(insets);
      const left = (view?.offsetLeft || 0) + 12 + parseFloat(safe.paddingLeft || 0);
      const top = (view?.offsetTop || 0) + 12 + parseFloat(safe.paddingTop || 0);
      const right = (view?.offsetLeft || 0) + (view?.width || window.innerWidth) - 12 - parseFloat(safe.paddingRight || 0);
      const bottom = (view?.offsetTop || 0) + (view?.height || window.innerHeight) - 12 - parseFloat(safe.paddingBottom || 0);
      return {left,top,right,bottom};
    }
    function place(left,top,b = bounds()) {
      chip.style.maxWidth = Math.max(44,b.right-b.left)+'px';
      const r = chip.getBoundingClientRect();
      const x = clamp(left,b.left,b.right-r.width), y = clamp(top,b.top,b.bottom-r.height);
      Object.assign(host.style,{left:x+'px',top:y+'px',right:'auto',bottom:'auto'});
      return {x:(x-b.left)/Math.max(1,b.right-b.left-r.width),y:(y-b.top)/Math.max(1,b.bottom-b.top-r.height)};
    }
    function placePanel(b = bounds()) {
      if (panel.hidden) return;
      panel.style.width = Math.min(360,b.right-b.left)+'px';
      const r = chip.getBoundingClientRect();
      const aboveSpace = Math.max(0,r.top-b.top-10), belowSpace = Math.max(0,b.bottom-r.bottom-10);
      const above = aboveSpace > belowSpace;
      panel.style.maxHeight = Math.max(0,above ? aboveSpace : belowSpace)+'px';
      const p = panel.getBoundingClientRect();
      panel.style.left = clamp(r.right-p.width,b.left,b.right-p.width)+'px';
      panel.style.top = (above ? r.top-p.height-10 : r.bottom+10)+'px';
    }
    function layout() {
      if (!host.isConnected || drag) return;
      const b = bounds();
      chip.style.maxWidth = Math.max(44,b.right-b.left)+'px';
      const r = chip.getBoundingClientRect();
      if (position) place(b.left+position.x*Math.max(0,b.right-b.left-r.width),b.top+position.y*Math.max(0,b.bottom-b.top-r.height),b);
      else place(b.right-r.width,b.bottom-r.height-(window.innerHeight < 500 ? 0 : 66),b);
      placePanel(b);
    }
    function save() { try { store.setItem(key,JSON.stringify(position)); } catch {} }
    chip.addEventListener('pointerdown',event => {
      if (event.isPrimary === false || event.button !== 0) return;
      suppressClick = false;
      const r = chip.getBoundingClientRect();
      drag = {id:event.pointerId,startX:event.clientX,startY:event.clientY,left:r.left,top:r.top,moved:false,previous:position};
      try { chip.setPointerCapture(event.pointerId); } catch {}
      event.stopPropagation();
    });
    chip.addEventListener('pointermove',event => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX-drag.startX, dy = event.clientY-drag.startY;
      if (!drag.moved && Math.hypot(dx,dy) < 7) return;
      drag.moved = true; suppressClick = true;
      chip.classList.add('dragging');
      position = place(drag.left+dx,drag.top+dy);
      placePanel();
      event.preventDefault(); event.stopPropagation();
    });
    function finish(event,cancelled) {
      if (!drag || event.pointerId !== drag.id) return;
      const finished = drag; drag = null;
      chip.classList.remove('dragging');
      if (cancelled) position = finished.previous;
      else if (finished.moved) save();
      try { if (chip.hasPointerCapture(event.pointerId)) chip.releasePointerCapture(event.pointerId); } catch {}
      layout(); event.stopPropagation();
    }
    chip.addEventListener('pointerup',event => finish(event,false));
    chip.addEventListener('pointercancel',event => finish(event,true));
    chip.addEventListener('lostpointercapture',event => finish(event,true));
    // A drag must not also open/close the settings. A fresh tap or keyboard click still works.
    chip.addEventListener('click',event => {
      if (suppressClick && event.detail !== 0) { event.preventDefault(); event.stopImmediatePropagation(); }
      suppressClick = false;
    },true);
    chip.addEventListener('keydown',event => {
      if (!event.altKey || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      const r = chip.getBoundingClientRect();
      position = place(r.left+(event.key === 'ArrowLeft' ? -20 : event.key === 'ArrowRight' ? 20 : 0),r.top+(event.key === 'ArrowUp' ? -20 : event.key === 'ArrowDown' ? 20 : 0));
      save(); placePanel();
    });
    shadow.getElementById('reset-position').addEventListener('click',() => {
      position = null;
      try { store.removeItem(key); } catch {}
      layout();
    });
    window.addEventListener('resize',layout);
    window.visualViewport?.addEventListener('resize',layout);
    window.visualViewport?.addEventListener('scroll',layout);
    // Button labels change with the hidden count; re-clamp after their width changes.
    if (window.ResizeObserver) new ResizeObserver(layout).observe(chip);
    layout();
    return layout;
  }

  const svgIcon = body => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const UI_ICONS = {
    pause: svgIcon('<path d="M9 6v12M15 6v12"/>'),
    play: svgIcon('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'),
    settings: svgIcon('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
    help: svgIcon('<circle cx="12" cy="12" r="9.5"/><path d="M9.3 9.3a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2 1-1.2 1.9v.4"/><path d="M12 17.2h.01"/>'),
    close: svgIcon('<path d="M6 6l12 12M18 6L6 18"/>'),
    add: svgIcon('<path d="M12 6v12M6 12h12"/>'),
    chevron: svgIcon('<path d="M7 10l5 5 5-5"/>'),
    star: svgIcon('<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>')
  };
  const RULES = 'sniffies-comfort-filter.rules.v1';
  const PREFERENCE_RANGES = 'sniffies-comfort-filter.preference-ranges.v1';
  const groupNames = {filters:'Filters',top:'Top Match',bottom:'Bottom Match'};
  const groupTitles = {filters:'Hides profiles that don’t match.',top:'Rings profiles that match your Top choices.',bottom:'Rings profiles that match your Bottom choices.'};
  let activeRuleGroup = 'filters', ruleGroups = core.sanitizeRuleGroups(null);
  const emptyRanges = () => Object.fromEntries(Object.keys(core.ranges).map(key => [key,[null,null]]));
  const sanitizePreferenceRanges = value => {
    const result = {top:emptyRanges(),bottom:emptyRanges()};
    for (const group of ['top','bottom']) {
      const sanitized = core.sanitizeConfig(value?.[group]);
      for (const key of Object.keys(core.ranges)) result[group][key] = sanitized[key];
    }
    return result;
  };
  let preferenceRanges = sanitizePreferenceRanges(null);
  function withoutRuleFields(value) {
    return {...value,comfort:{},bodies:[],positions:[],activity:'any'};
  }
  try {
    const savedRules = JSON.parse(store.getItem(RULES));
    if (savedRules) ruleGroups = core.sanitizeRuleGroups(savedRules);
    else {
      ruleGroups.filters = core.rulesFromConfig(config);
      store.setItem(RULES,JSON.stringify(ruleGroups));
    }
    config = withoutRuleFields(config);
    store.setItem(SETTINGS,JSON.stringify(config));
  } catch { config = withoutRuleFields(config); }
  try { preferenceRanges = sanitizePreferenceRanges(JSON.parse(store.getItem(PREFERENCE_RANGES))); } catch {}
  function savePreferenceRanges(next = preferenceRanges) {
    preferenceRanges = sanitizePreferenceRanges(next);
    try { store.setItem(PREFERENCE_RANGES,JSON.stringify(preferenceRanges)); } catch {}
    schedule();
  }
  function activeFormConfig() {
    return activeRuleGroup === 'filters' ? config : {...core.defaults(),...preferenceRanges[activeRuleGroup],units:config.units,missing:config.missing};
  }
  function ruleLabel(rule) {
    const label = core.ruleAttributes.find(([id]) => id === rule.attribute)?.[1] || rule.attribute;
    return `${rule.condition === 'has' ? 'Has' : 'Doesn’t have'} · ${label}`;
  }
  function saveRuleGroups(next = ruleGroups) {
    ruleGroups = core.sanitizeRuleGroups(next);
    try { store.setItem(RULES,JSON.stringify(ruleGroups)); } catch {}
    renderRuleBuilder(); schedule();
  }
  // ---- Panel rendering -------------------------------------------------
  const THRESHOLD = 'sniffies-comfort-filter.match-threshold.v1';
  const sanitizeThresholds = value => {
    const out = {top:75,bottom:75};
    for (const g of ['top','bottom']) { const n = Number(value?.[g]); if (Number.isFinite(n) && n >= 50 && n <= 95) out[g] = Math.round(n/5)*5; }
    return out;
  };
  let thresholds = sanitizeThresholds(null);
  try { thresholds = sanitizeThresholds(JSON.parse(store.getItem(THRESHOLD))); } catch {}
  function saveThreshold(group,value) {
    thresholds = sanitizeThresholds({...thresholds,[group]:value});
    try { store.setItem(THRESHOLD,JSON.stringify(thresholds)); } catch {}
    renderModeHint(); schedule();
  }
  const modeHints = {
    filters: () => '',
    top: () => 'Adds a cyan ring. Does not hide profiles.',
    bottom: () => 'Adds a violet ring. Does not hide profiles.'
  };
  function renderModeHint() {
    if (!shadow) return;
    const hint = shadow.getElementById('mode-hint'), text = modeHints[activeRuleGroup]();
    if (hint.textContent !== text) hint.textContent = text;
    hint.dataset.group = activeRuleGroup; hint.hidden = !text;
    const row = shadow.getElementById('threshold-row'), input = shadow.getElementById('threshold');
    row.hidden = activeRuleGroup === 'filters';
    if (activeRuleGroup !== 'filters') {
      if (input.value !== String(thresholds[activeRuleGroup])) input.value = String(thresholds[activeRuleGroup]);
      shadow.getElementById('threshold-value').textContent = `${thresholds[activeRuleGroup]}%`;
      input.setAttribute('aria-valuetext',`match percentage above ${thresholds[activeRuleGroup]}`);
      input.style.setProperty('--fill',`${(thresholds[activeRuleGroup]-50)/45*100}%`);
    }
  }
  // Options for a builder or chip set: [value, label, category].
  function domainOptions(domain) {
    if (domain === 'comfort') return core.comfortOptions.map(([id,label]) => [id,label,'']);
    if (domain === 'body') return core.bodies.map(([id,label]) => [id,label,'']);
    // Sniffies' own order and wording for positions.
    if (domain === 'position') return [['top-dom','Dom Top'],['top','Top'],['top-sub','Passive Top'],['vers-top','Vers Top'],['vers','Vers'],['vers-bottom','Vers Bottom'],['bottom-power','Power Bottom'],['bottom','Bottom'],['bottom-sub','Submissive Bottom'],['side','Side']].map(([id,label]) => [id,label,'']);
    if (domain === 'ptype') return core.profileTypes.map(([id,label]) => [id,label,'']);
    const key = domain.split(':')[1], attribute = core.attributeByKey.get(key);
    if (attribute.fixed) return attribute.fixed.map(([id,label]) => [id,label,'']);
    const options = new Map(Object.entries(vocabulary[key] || {}).map(([k,v]) => [k,[k,v.l,v.c || '']]));
    // Values saved in any tab stay listed even before they are seen again.
    for (const rules of Object.values(ruleGroups)) for (const rule of rules) {
      const [kind,k,value] = rule.attribute.split(':');
      if (kind === 'attr' && k === key && !options.has(value)) options.set(value,[value,value.replace(/\b\w/g,c => c.toUpperCase()),'']);
    }
    return [...options.values()].sort((a,b) => a[1].localeCompare(b[1]));
  }
  const ruleAttribute = (domain,value) => domain === 'comfort' || domain === 'body' || domain === 'position' ? `${domain}:${value}` : `${domain}:${value}`;
  const domainRules = (domain,rules = ruleGroups[activeRuleGroup]) => rules.filter(rule => rule.attribute.startsWith(domain+':'));
  const categoryName = c => c ? c[0].toUpperCase()+c.slice(1) : 'Other';
  function ruleText(rule) {
    const parts = rule.attribute.split(':');
    const domain = parts[0] === 'attr' ? `attr:${parts[1]}` : parts[0], value = parts[0] === 'attr' ? parts[2] : parts[1];
    const option = domainOptions(domain).find(([v]) => v === value);
    return `${rule.condition === 'has' ? 'Has' : 'Doesn’t have'} · ${option?.[1] || value}`;
  }
  // ---- Drawer (Dec 11 design handoff): one field list drives both layouts ----
  // Group names live here only, so renaming them is a one-line change.
  const SECTION_TITLES = {status:'Status & account',who:'Who they are',want:'What they want'};
  const SECTION_SUBTITLES = {who:'Position, age, body type, expression…',want:'Looking for, into, comfort levels, and more'};
  // Catalog order is display order in both layouts: Who they are always comes before What they want.
  const FIELDS = [
    {id:'online',label:'Online status',kind:'select',domain:'activity',section:'status',placeholder:'Choose status…',options:[['now','Online'],['10','10 min'],['30','30 min'],['60','1 hr']]},
    {id:'chat',label:'Chat history',kind:'select',domain:'chat',section:'status',placeholder:'Choose history…',options:[['with','With history'],['without','Without history']]},
    {id:'photo',label:'Require photos',kind:'switch',domain:'photo',section:'status'},
    {id:'location',label:'Host / travel',kind:'chips',domain:'attr:location',section:'status'},
    {id:'ptype',label:'Profile type',kind:'chips',domain:'ptype',section:'status',wide:true,segmented:true},
    {id:'visiting',label:'Visiting',kind:'chips',domain:'visiting',section:'status',single:true},
    {id:'position',label:'Position',kind:'multi',domain:'position',section:'who',placeholder:'Choose positions…'},
    {id:'age',label:'Age',kind:'range',key:'age',section:'who'},
    {id:'height',label:'Height',kind:'range',key:'height',section:'who'},
    {id:'weight',label:'Weight',kind:'range',key:'weight',section:'who'},
    {id:'endowment',label:'Endowment',kind:'range',key:'endowment',section:'who'},
    {id:'body',label:'Body type',kind:'multi',domain:'body',section:'who',placeholder:'Choose body types…'},
    {id:'expression',label:'Expression',kind:'rule',domain:'attr:expression',section:'who'},
    {id:'lookingfor',label:'Looking for',kind:'multi',domain:'attr:lookingfor',section:'want',placeholder:'Choose…'},
    {id:'into',label:'Into',kind:'multi',domain:'attr:into',section:'want',placeholder:'Choose…'},
    {id:'comfort',label:'Comfort levels',kind:'rule',domain:'comfort',section:'want'},
    {id:'fetishes',label:'Fetishes',kind:'rule',domain:'attr:fetishes',section:'want'},
    {id:'kinks',label:'Kinks',kind:'rule',domain:'attr:kinks',section:'want'},
    {id:'interaction',label:'Interaction',kind:'rule',domain:'attr:interaction',section:'want'}
  ];
  const fieldById = new Map(FIELDS.map(f => [f.id,f]));
  // Form builder (trial layout, Settings): the user picks which fields show. Shared by all three tabs.
  const FORM = 'sniffies-comfort-filter.form-builder.v1';
  const STARTER_FIELDS = ['online','chat','photo','location','ptype','position','age'];
  const sanitizeForm = value => {
    // Layouts saved before the design handoff (v3) start again from the new starters.
    const fields = value?.v === 3 && Array.isArray(value.fields) ? [...new Set(value.fields.filter(id => fieldById.has(id)))] : [...STARTER_FIELDS];
    return {v:3,on:value?.on === true,fields};
  };
  let form = sanitizeForm(null);
  try { form = sanitizeForm(JSON.parse(store.getItem(FORM))); } catch {}
  function saveForm(next) { form = sanitizeForm({...next,v:3}); try { store.setItem(FORM,JSON.stringify(form)); } catch {} renderForm(); }
  const rangeActive = (field,cfg = activeFormConfig()) => cfg[field.key]?.some(v => v !== null);
  const groupConfig = group => group === 'filters' ? config : preferenceRanges[group];
  const fieldInGroup = (field,group) => field.kind === 'range' ? rangeActive(field,groupConfig(group)) : ruleGroups[group].some(r => r.attribute.startsWith(field.domain+':'));
  const fieldHasValue = field => ['filters','top','bottom'].some(g => fieldInGroup(field,g));
  const fieldActive = field => fieldInGroup(field,activeRuleGroup);
  // Removing a field clears it in every tab, so a hidden field never filters.
  function clearField(field) {
    if (field.kind === 'range') {
      config = {...config,[field.key]:[null,null]};
      try { store.setItem(SETTINGS,JSON.stringify(config)); } catch {}
      const next = structuredClone(preferenceRanges); for (const g of ['top','bottom']) next[g][field.key] = [null,null];
      savePreferenceRanges(next);
    } else {
      const next = structuredClone(ruleGroups);
      for (const g of Object.keys(next)) next[g] = next[g].filter(r => !r.attribute.startsWith(field.domain+':'));
      saveRuleGroups(next);
    }
  }
  function removeField(field) {
    const before = {rules:structuredClone(ruleGroups),config:structuredClone(config),ranges:structuredClone(preferenceRanges),form:structuredClone(form)};
    const matchTabs = ['top','bottom'].filter(g => fieldInGroup(field,g)).map(g => groupNames[g]);
    clearField(field); saveForm({...form,fields:form.fields.filter(id => id !== field.id)});
    showNotice(`Removed ${field.label}${matchTabs.length ? `. Also cleared it on ${matchTabs.join(' and ')}` : ''}.`,() => {
      config = before.config; try { store.setItem(SETTINGS,JSON.stringify(config)); } catch {}
      savePreferenceRanges(before.ranges); saveRuleGroups(before.rules); saveForm(before.form); scan();
    });
  }
  let noticeTimer = 0;
  function showNotice(text,undo) {
    const bar = shadow.getElementById('notice');
    bar.querySelector('span').textContent = text;
    bar._undo = undo; bar.hidden = false;
    clearTimeout(noticeTimer); noticeTimer = setTimeout(() => { bar.hidden = true; },10000);
  }
  function rangeLabel(key) {
    const imperial = displayedUnits === 'imperial';
    return {age:'Age',height:imperial ? 'Height · ft/in' : 'Height · cm',weight:imperial ? 'Weight · lb' : 'Weight · kg',endowment:imperial ? 'Endowment · in' : 'Endowment · cm'}[key];
  }
  const chipOptions = field => field.id === 'visiting' ? [['yes','Visiting'],['no','Not visiting']] : domainOptions(field.domain).map(([v,l]) => [v,l]);
  function fieldHTML(field,removable) {
    const remove = removable ? `<button type="button" class="field-remove" data-remove-field="${field.id}" aria-label="Remove ${field.label}" title="Remove">${UI_ICONS.close}</button>` : '';
    let body;
    if (field.kind === 'select') body = `<div class="select-wrap"><select class="field-select" data-select="${field.domain}" aria-labelledby="label-${field.id}"><option value="">${field.placeholder}</option>${field.options.map(([v,l]) => `<option value="${v}">${l}</option>`).join('')}</select>${UI_ICONS.chevron}</div>`;
    else if (field.kind === 'switch') body = `<label class="switch"><input type="checkbox" role="switch" data-switch="${field.domain}" aria-labelledby="label-${field.id}"><span class="track" aria-hidden="true"></span><span class="switch-text">Off</span></label>`;
    else if (field.kind === 'chips') body = `<div class="chips${field.segmented ? ' segmented' : ''}" role="group" aria-labelledby="label-${field.id}" data-chips="${field.domain}"${field.single ? ' data-single="1"' : ''}>${chipOptions(field).map(([v,l]) => `<button type="button" class="chip" data-value="${v}" aria-pressed="false">${l}</button>`).join('')}</div>`;
    else if (field.kind === 'range') {
      const key = field.key;
      body = `<div class="pair">${key === 'height' ? `<select id="${key}-min" aria-label="Minimum height"></select><span>to</span><select id="${key}-max" aria-label="Maximum height"></select>` : `<label class="bound"><span>Min</span><input id="${key}-min" type="text" inputmode="decimal" aria-label="Minimum ${key}"></label><span>to</span><label class="bound"><span>Max</span><input id="${key}-max" type="text" inputmode="decimal" aria-label="Maximum ${key}"></label>`}</div>`;
    } else body = `<div data-builder="${field.domain}" data-kind="${field.kind}" data-label="${field.label}" data-placeholder="${field.placeholder || 'Choose…'}"></div>`;
    const label = `<span class="field-label" id="label-${field.id}"${field.kind === 'range' ? ` data-range-label="${field.key}"` : ''}>${field.kind === 'range' ? rangeLabel(field.key) : field.label}</span>`;
    return `<div class="field${field.wide ? ' wide' : ''}" data-field="${field.id}"><div class="field-head">${label}${remove}</div>${body}</div>`;
  }
  let formSignature = '';
  function renderForm() {
    if (!shadow) return;
    const container = shadow.getElementById('form');
    const builder = form.on, editable = builder && activeRuleGroup === 'filters';
    const signature = JSON.stringify([builder,builder ? form.fields : 0,editable]);
    if (signature !== formSignature) {
      const open = new Set([...container.querySelectorAll('details[data-section][open]')].map(d => d.dataset.section));
      formSignature = signature;
      const list = section => FIELDS.filter(f => f.section === section && (!builder || form.fields.includes(f.id)));
      const status = list('status');
      let html = status.length || !builder ? `<section class="card" data-group="status"><h3 class="card-title">${SECTION_TITLES.status}</h3><div class="status-grid">${status.map(f => fieldHTML(f,editable)).join('')}</div></section>` : '';
      if (builder) {
        // Form builder: no accordions. The picker sits only on Filters; Match tabs share its fields.
        const groups = ['who','want'].map(s => [s,list(s)]).filter(([,fields]) => fields.length);
        html += `<section class="card" data-group="prefs"><h3 class="card-title">Profile &amp; preferences</h3>${editable ? `<div id="builder-bar"><div class="combo add-field"><span class="plus" aria-hidden="true">${UI_ICONS.add}</span><input id="add-field" type="text" class="combo-input" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="add-field-list" autocomplete="off" spellcheck="false" placeholder="Add a filter…" aria-label="Add a filter"><button type="button" id="add-field-toggle" class="combo-toggle" tabindex="-1" aria-label="Show filters you can add">${UI_ICONS.chevron}</button></div><div id="add-field-list" class="combo-list" role="listbox" aria-label="Filters you can add" hidden></div><p class="hint">A few fields are shown by default. Add or remove filters anytime.</p></div>` : ''}${groups.map(([s,fields]) => `<div class="subgroup" data-subgroup="${s}"><h4 class="subhead">${SECTION_TITLES[s]}</h4>${fields.map(f => fieldHTML(f,editable)).join('')}</div>`).join('')}${!groups.length && !editable ? '<p class="hint">Add filters on the Filters tab.</p>' : ''}</section>`;
      } else {
        // Full form: same fields and order, grouped; both groups start collapsed.
        html += ['who','want'].map(s => `<details class="acc card" data-section="${s}"${open.has(s) ? ' open' : ''}><summary><span class="acc-chev" aria-hidden="true">${UI_ICONS.chevron}</span><span class="acc-text"><span class="acc-title">${SECTION_TITLES[s]}</span><span class="acc-sub">${SECTION_SUBTITLES[s]}</span></span><span class="active-count" data-count="section:${s}" hidden></span></summary><div class="acc-body">${list(s).map(f => fieldHTML(f,false)).join('')}</div></details>`).join('');
      }
      container.innerHTML = html;
      wireForm(container);
      if (editable) wireAddField();
      fillForm(activeFormConfig());
      for (const b of shadow.querySelectorAll('#form-builder [data-value]')) b.setAttribute('aria-checked',String((b.dataset.value === 'yes') === form.on));
    }
    renderRuleBuilder();
  }
  let rangeTimer = 0;
  function toggleValue(domain,value,single) {
    const current = domainRules(domain).filter(r => r.condition === 'has').map(r => r.attribute.slice(domain.length+1));
    const on = current.includes(value);
    replaceCategoryRules(domain,single ? (on ? [] : [value]) : on ? current.filter(v => v !== value) : [...current,value]);
  }
  function wireForm(container) {
    for (const select of container.querySelectorAll('[data-select]')) select.addEventListener('change',() => replaceCategoryRules(select.dataset.select,select.value ? [select.value] : []));
    for (const input of container.querySelectorAll('[data-switch]')) input.addEventListener('change',() => replaceCategoryRules(input.dataset.switch,input.checked ? ['yes'] : []));
    for (const group of container.querySelectorAll('[data-chips]')) group.addEventListener('click',event => {
      const chip = event.target.closest('.chip'); if (chip) toggleValue(group.dataset.chips,chip.dataset.value,!!group.dataset.single);
    });
    for (const b of container.querySelectorAll('[data-remove-field]')) b.addEventListener('click',() => removeField(fieldById.get(b.dataset.removeField)));
    for (const d of container.querySelectorAll('details[data-section]')) d.addEventListener('toggle',() => { if (d.open) for (const l of d.querySelectorAll('.rule-list')) capPills(l); });
    // Ranges apply by themselves: after a short pause, or at once on Enter / leaving the box.
    // While an entry is incomplete or invalid, the last valid range stays in effect.
    for (const input of container.querySelectorAll('.pair input')) {
      input.addEventListener('input',() => { clearTimeout(rangeTimer); rangeTimer = setTimeout(() => applyRanges(false),700); });
      input.addEventListener('change',() => { clearTimeout(rangeTimer); applyRanges(true); });
      input.addEventListener('keydown',event => { if (event.key === 'Enter') { clearTimeout(rangeTimer); applyRanges(true); } });
    }
    for (const select of container.querySelectorAll('.pair select')) select.addEventListener('change',() => applyRanges(true));
    for (const b of container.querySelectorAll('[data-builder]')) renderBuilder(b);
  }
  function applyRanges(showErrors) {
    let draft;
    try { draft = readForm(); } catch (error) { if (showErrors) showError(error.message); return false; }
    showError('');
    if (activeRuleGroup === 'filters') saveConfig(draft);
    else { const next = structuredClone(preferenceRanges); for (const key of Object.keys(core.ranges)) next[activeRuleGroup][key] = draft[key]; savePreferenceRanges(next); }
    renderRuleBuilder();
    return true;
  }
  // Pickers: one searchable combo box (type to narrow, or open the list; long
  // lists are grouped by Sniffies' sections such as Body or Clothing). Picking
  // applies at once. Multi fields toggle values; rule fields add Has / Doesn't
  // have with the chosen tag, and the opposite operator replaces the old pill.
  let comboSeq = 0;
  function buildBuilder(container) {
    const domain = container.dataset.builder, label = container.dataset.label, multi = container.dataset.kind === 'multi', id = `combo-${++comboSeq}`;
    container.innerHTML = `<div class="builder${multi ? ' single' : ''}">${multi ? '' : `<div class="select-wrap op"><select class="condition" aria-label="${label} operator"><option value="has">Has</option><option value="not">Doesn’t have</option></select>${UI_ICONS.chevron}</div>`}<div class="combo"><input type="text" class="combo-input" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}" autocomplete="off" spellcheck="false" placeholder="${multi ? container.dataset.placeholder : 'Search tags…'}" aria-label="${label}"><button type="button" class="combo-toggle" tabindex="-1" aria-label="Show all ${label} options">${UI_ICONS.chevron}</button></div></div><div class="combo-list" id="${id}" role="listbox" aria-label="${label} options"${multi ? ' aria-multiselectable="true"' : ''} hidden></div><p class="status hint" role="status" aria-live="polite"></p><div class="rule-list" aria-label="${label} chosen"></div>`;
    const input = container.querySelector('.combo-input'), list = container.querySelector('.combo-list'), status = container.querySelector('.status');
    const state = {active:-1};
    const items = () => [...list.querySelectorAll('[role="option"]')];
    const setActive = i => {
      const all = items();
      for (const el of all) el.classList.remove('active');
      if (!all.length || i < 0) { state.active = -1; input.removeAttribute('aria-activedescendant'); return; }
      state.active = (i+all.length) % all.length;
      all[state.active].classList.add('active');
      input.setAttribute('aria-activedescendant',all[state.active].id);
      all[state.active].scrollIntoView({block:'nearest'});
    };
    const open = () => { fillCombo(container); list.hidden = false; input.setAttribute('aria-expanded','true'); container.classList.add('open'); };
    const close = () => { list.hidden = true; input.setAttribute('aria-expanded','false'); input.removeAttribute('aria-activedescendant'); state.active = -1; container.classList.remove('open'); };
    const choose = value => {
      const attribute = ruleAttribute(domain,value), next = structuredClone(ruleGroups), rules = next[activeRuleGroup];
      if (multi) {
        const on = rules.some(r => r.attribute === attribute && r.condition === 'has');
        next[activeRuleGroup] = rules.filter(r => r.attribute !== attribute);
        if (!on) next[activeRuleGroup].push({condition:'has',attribute});
      } else {
        const condition = container.querySelector('.condition').value;
        next[activeRuleGroup] = rules.filter(r => r.attribute !== attribute);
        next[activeRuleGroup].push({condition,attribute});
      }
      status.textContent = ''; input.value = '';
      saveRuleGroups(next);
      if (multi) { open(); setActive(-1); } else close();
      input.focus();
    };
    input.addEventListener('input',() => { open(); setActive(input.value.trim() ? 0 : -1); });
    input.addEventListener('focus',() => open());
    input.addEventListener('click',() => { if (list.hidden) open(); });
    input.addEventListener('blur',() => setTimeout(() => { if (!container.contains(shadow.activeElement)) { close(); input.value = ''; status.textContent = ''; } },150));
    input.addEventListener('keydown',event => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); if (list.hidden) open(); setActive(state.active+(event.key === 'ArrowDown' ? 1 : -1)); }
      else if (event.key === 'Enter') {
        event.preventDefault();
        const pick = items()[state.active];
        if (!list.hidden && pick) { choose(pick.dataset.value); return; }
        const typed = core.normalize(input.value), match = typed && domainOptions(domain).find(([,text]) => core.normalize(text) === typed);
        if (match) choose(match[0]); else if (typed) status.textContent = 'Pick an option from the list.';
      }
      else if (event.key === 'Escape' && !list.hidden) { event.preventDefault(); event.stopPropagation(); close(); }
    });
    container.querySelector('.combo-toggle').addEventListener('click',() => { if (list.hidden) { input.focus(); open(); } else close(); });
    list.addEventListener('mousedown',event => event.preventDefault());
    list.addEventListener('click',event => { const el = event.target.closest('[role="option"]'); if (el) choose(el.dataset.value); });
    container.dataset.built = '1';
  }
  function fillCombo(container) {
    const domain = container.dataset.builder, list = container.querySelector('.combo-list'), input = container.querySelector('.combo-input');
    const term = core.normalize(input.value || '');
    const all = domainOptions(domain);
    const picked = new Map(domainRules(domain).map(r => [r.attribute.slice(domain.length+1),r.condition]));
    const options = all.filter(([,label,category]) => !term || core.normalize(label).includes(term) || core.normalize(category).includes(term));
    list.replaceChildren();
    if (!options.length) { const none = document.createElement('div'); none.className = 'combo-empty'; none.textContent = all.length ? 'No match' : 'Appears after you open a few profiles'; list.append(none); return; }
    const groups = new Map();
    for (const option of options) { const c = option[2]; if (!groups.has(c)) groups.set(c,[]); groups.get(c).push(option); }
    const hasCategories = [...groups.keys()].some(Boolean);
    let n = 0;
    for (const [category,entries] of [...groups].sort((a,b) => (a[0] ? 0 : 1)-(b[0] ? 0 : 1) || a[0].localeCompare(b[0]))) {
      let parent = list;
      if (hasCategories) {
        parent = document.createElement('div'); parent.setAttribute('role','group');
        const head = document.createElement('div'); head.className = 'combo-group'; head.textContent = categoryName(category); head.id = `${list.id}-g${n++}`;
        parent.setAttribute('aria-labelledby',head.id); parent.append(head); list.append(parent);
      }
      for (const [value,label] of entries) {
        const el = document.createElement('div'); el.setAttribute('role','option'); el.className = 'combo-option'; el.dataset.value = value; el.id = `${list.id}-o${n++}`; el.textContent = label;
        const state = picked.get(value);
        el.setAttribute('aria-selected',String(!!state));
        if (state) el.classList.add(state === 'not' ? 'picked-not' : 'picked');
        parent.append(el);
      }
    }
  }
  // Pills: two rows at most, then "+N more" (tap to show all).
  function capPills(list) {
    const pills = [...list.querySelectorAll('.rule-row')];
    list.querySelector('.more-pills')?.remove();
    for (const p of pills) p.hidden = false;
    if (list.dataset.expanded === '1' || pills.length < 3 || !list.offsetParent) return;
    const rowOf = el => el.offsetTop;
    const rows = [...new Set(pills.map(rowOf))].sort((a,b) => a-b);
    if (rows.length <= 2) return;
    const more = document.createElement('button'); more.type = 'button'; more.className = 'more-pills';
    more.addEventListener('click',() => { list.dataset.expanded = '1'; capPills(list); });
    list.append(more);
    let hidden = pills.filter(p => rowOf(p) > rows[1]);
    for (const p of hidden) p.hidden = true;
    const update = () => { more.textContent = `+${hidden.length} more`; more.setAttribute('aria-label',`Show ${hidden.length} more`); };
    update();
    // Make room for the "+N more" button on the second row.
    for (let i = pills.length-1-hidden.length; i >= 0 && more.offsetTop > rows[1]; i--) { pills[i].hidden = true; hidden = [pills[i],...hidden]; update(); }
  }
  function renderBuilder(container) {
    if (!container.dataset.built) buildBuilder(container);
    if (!container.querySelector('.combo-list').hidden) fillCombo(container);
    const multi = container.dataset.kind === 'multi', domain = container.dataset.builder;
    const empty = !domainOptions(domain).length;
    for (const el of container.querySelectorAll('.builder')) el.hidden = empty;
    let note = container.querySelector('.empty-note');
    if (empty && !note) { note = document.createElement('p'); note.className = 'hint empty-note'; note.textContent = 'Appears after you open a few profiles.'; container.prepend(note); }
    if (note) note.hidden = !empty;
    const list = container.querySelector('.rule-list');
    const rules = domainRules(domain);
    const text = rule => multi ? (domainOptions(domain).find(([v]) => v === rule.attribute.slice(domain.length+1))?.[1] || rule.attribute.slice(domain.length+1)) : ruleText(rule);
    const signature = rules.map(r => r.condition+r.attribute+text(r)).join('|');
    if (list.dataset.signature === signature) return;
    list.replaceChildren(); delete list.dataset.expanded;
    for (const rule of rules) {
      const row = document.createElement('div'); row.className = 'rule-row';
      const label = document.createElement('span'); label.textContent = text(rule);
      if (rule.condition === 'not') row.classList.add('not');
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'rule-remove'; remove.innerHTML = UI_ICONS.close; remove.setAttribute('aria-label','Remove '+text(rule));
      remove.addEventListener('click',() => { const next = structuredClone(ruleGroups); next[activeRuleGroup] = next[activeRuleGroup].filter(r => !(r.attribute === rule.attribute && r.condition === rule.condition)); saveRuleGroups(next); });
      row.append(label,remove); list.append(row);
    }
    list.dataset.signature = signature;
    capPills(list);
  }
  function renderRuleBuilder() {
    if (!shadow) return;
    for (const button of shadow.querySelectorAll('[data-rule-group]')) {
      const selected = button.dataset.ruleGroup === activeRuleGroup;
      button.setAttribute('aria-selected',String(selected)); button.tabIndex = selected ? 0 : -1;
    }
    if (!shadow.getElementById('form')) return;
    const current = domain => domainRules(domain).filter(r => r.condition === 'has').map(r => r.attribute.slice(domain.length+1));
    for (const select of shadow.querySelectorAll('[data-select]')) {
      const value = current(select.dataset.select)[0] || '';
      // A rule saved by 1.6 or earlier as "Online now" maps to Online.
      if (select.value !== value) select.value = select.querySelector(`option[value="${CSS.escape(value)}"]`) ? value : '';
      select.classList.toggle('unset',!select.value);
    }
    for (const input of shadow.querySelectorAll('[data-switch]')) {
      input.checked = current(input.dataset.switch).includes('yes');
      input.closest('.switch').querySelector('.switch-text').textContent = input.checked ? 'On' : 'Off';
    }
    for (const group of shadow.querySelectorAll('[data-chips]')) {
      const on = new Set(current(group.dataset.chips));
      for (const chip of group.querySelectorAll('.chip')) { const v = String(on.has(chip.dataset.value)); if (chip.getAttribute('aria-pressed') !== v) chip.setAttribute('aria-pressed',v); }
    }
    for (const container of shadow.querySelectorAll('[data-builder]')) renderBuilder(container);
    for (const el of shadow.querySelectorAll('[data-field]')) el.classList.toggle('has-value',fieldActive(fieldById.get(el.dataset.field)));
    for (const badge of shadow.querySelectorAll('[data-count]')) {
      const section = badge.dataset.count.slice(8);
      const n = FIELDS.filter(f => f.section === section && fieldActive(f)).length;
      const text = n ? `${n} active` : '';
      if (badge.textContent !== text) badge.textContent = text;
      badge.hidden = !n;
    }
    renderModeHint();
    renderAddField();
  }
  // "Add a filter…": every field not on the form, grouped like the drawer.
  function renderAddField() {
    const list = shadow.getElementById('add-field-list');
    if (!list || list.hidden) return;
    const input = shadow.getElementById('add-field'), term = core.normalize(input.value || '');
    const available = FIELDS.filter(f => !form.fields.includes(f.id) && (!term || core.normalize(f.label).includes(term)));
    list.replaceChildren();
    if (!available.length) { const none = document.createElement('div'); none.className = 'combo-empty'; none.textContent = term ? 'No match' : 'Every filter is on the form'; list.append(none); return; }
    for (const [section,title] of Object.entries(SECTION_TITLES)) {
      const entries = available.filter(f => f.section === section);
      if (!entries.length) continue;
      const group = document.createElement('div'); group.setAttribute('role','group');
      const head = document.createElement('div'); head.className = 'combo-group'; head.textContent = title; head.id = `add-g-${section}`;
      group.setAttribute('aria-labelledby',head.id); group.append(head);
      for (const f of entries) { const el = document.createElement('div'); el.setAttribute('role','option'); el.className = 'combo-option'; el.id = `add-o-${f.id}`; el.dataset.field = f.id; el.textContent = f.label; el.setAttribute('aria-selected','false'); group.append(el); }
      list.append(group);
    }
  }
  function wireAddField() {
    const input = shadow.getElementById('add-field'), list = shadow.getElementById('add-field-list');
    let active = -1;
    const items = () => [...list.querySelectorAll('[role="option"]')];
    const setActive = i => { const all = items(); all.forEach(el => el.classList.remove('active')); if (!all.length || i < 0) { active = -1; input.removeAttribute('aria-activedescendant'); return; } active = (i+all.length) % all.length; all[active].classList.add('active'); input.setAttribute('aria-activedescendant',all[active].id); all[active].scrollIntoView({block:'nearest'}); };
    const open = () => { list.hidden = false; input.setAttribute('aria-expanded','true'); renderAddField(); };
    const close = () => { list.hidden = true; input.setAttribute('aria-expanded','false'); active = -1; };
    // Add as many as wanted: the list reopens after each pick.
    const add = id => { saveForm({...form,fields:[...form.fields,id]}); const again = shadow.getElementById('add-field'); again?.focus(); };
    input.addEventListener('focus',open);
    input.addEventListener('click',() => { if (list.hidden) open(); });
    input.addEventListener('input',() => { open(); setActive(input.value.trim() ? 0 : -1); });
    input.addEventListener('blur',() => setTimeout(() => { if (shadow.activeElement !== input) { close(); input.value = ''; } },150));
    input.addEventListener('keydown',event => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); if (list.hidden) open(); setActive(active+(event.key === 'ArrowDown' ? 1 : -1)); }
      else if (event.key === 'Enter') { event.preventDefault(); const pick = items()[active] || (input.value.trim() && items()[0]); if (pick) add(pick.dataset.field); }
      else if (event.key === 'Escape' && !list.hidden) { event.preventDefault(); event.stopPropagation(); close(); }
    });
    shadow.getElementById('add-field-toggle').addEventListener('click',() => { if (list.hidden) { input.focus(); open(); } else close(); });
    list.addEventListener('mousedown',event => event.preventDefault());
    list.addEventListener('click',event => { const el = event.target.closest('[role="option"]'); if (el) add(el.dataset.field); });
  }
  function replaceCategoryRules(domain,values) {
    const next = structuredClone(ruleGroups);
    next[activeRuleGroup] = next[activeRuleGroup].filter(rule => !rule.attribute.startsWith(domain+':'));
    for (const value of values) next[activeRuleGroup].push({condition:'has',attribute:`${domain}:${value}`});
    saveRuleGroups(next);
  }
  function ruleActivityEnabled() {
    return Object.values(ruleGroups).some(rules => rules.some(rule => rule.attribute.startsWith('activity:')));
  }

  const FAVORITES = 'sniffies-comfort-filter.favorites.v1';
  let favorites = [];
  try { favorites = core.sanitizeFavorites(JSON.parse(store.getItem(FAVORITES))); } catch {}
  function writeFavorites(next, status) {
    const clean = core.sanitizeFavorites(next);
    try { store.setItem(FAVORITES,JSON.stringify(clean)); }
    catch { status.textContent = 'Could not save. Browser storage may be full or unavailable.'; return false; }
    favorites = clean;
    renderFavorites(); schedule();
    return true;
  }
  function saveFriend(id, name, status, url) {
    const prior = favorites.find(friend => friend.id === id) || {};
    const clean = core.sanitizeFavorites([{...prior,id,name,url:url || prior.url,createdAt:prior.createdAt || new Date().toISOString(),updatedAt:new Date().toISOString()}])[0];
    if (!clean) { status.textContent = 'Enter a name for this friend.'; return false; }
    if (!favorites.some(friend => friend.id === id) && favorites.length >= 500) { status.textContent = 'Your list is full. Remove a friend before adding another.'; return false; }
    return writeFavorites([...favorites.filter(friend => friend.id !== id),clean],status);
  }
  function renderFavorites() {
    if (!shadow) return;
    const list = shadow.getElementById('favorites-list');
    const summary = shadow.getElementById('favorites-summary');
    if (!list) return;
    shadow.getElementById('favorites-count').textContent = String(favorites.length);
    list.replaceChildren();
    if (!favorites.length) { const hint = document.createElement('p'); hint.textContent = 'Tap ☆ in a profile’s corner to save a friend.'; list.append(hint); return; }
    for (const friend of [...favorites].sort((a,b) => a.name.localeCompare(b.name))) {
      const row = document.createElement('div'); row.className = 'favorite-row';
      const name = document.createElement('input'); name.type = 'text'; name.maxLength = 80; name.value = friend.name; name.setAttribute('aria-label','Name for '+friend.name);
      const actions = document.createElement('div'); actions.className = 'actions';
      const open = document.createElement(friend.url ? 'a' : 'span'); open.className = 'secondary'; open.textContent = friend.url ? 'Open' : 'Open unavailable';
      if (friend.url) { open.href = friend.url; open.setAttribute('aria-label','Open '+friend.name); }
      else { open.setAttribute('aria-disabled','true'); open.title = 'Open this profile and save it again to repair its link.'; }
      const save = document.createElement('button'); save.type = 'button'; save.className = 'secondary'; save.textContent = 'Save name';
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'secondary'; remove.textContent = 'Remove'; remove.setAttribute('aria-label','Remove '+friend.name);
      const status = shadow.getElementById('favorites-status');
      save.addEventListener('click',() => { if (saveFriend(friend.id,name.value,status)) status.textContent = 'Name saved.'; });
      name.addEventListener('keydown',event => { if (event.key === 'Enter') { event.preventDefault(); save.click(); } });
      remove.addEventListener('click',() => { if (writeFavorites(favorites.filter(item => item.id !== friend.id),status)) status.textContent = 'Friend removed.'; });
      actions.append(open,save,remove); row.append(name,actions); list.append(row);
    }
  }
  function repairFavoriteLinks(verifiedIds) {
    let changed = false;
    const next = favorites.map(friend => {
      if (friend.url || !verifiedIds.has(friend.id)) return friend;
      changed = true; return {...friend,url:`/profile/${friend.id}`,updatedAt:new Date().toISOString()};
    });
    if (changed) writeFavorites(next,shadow?.getElementById('favorites-status') || {textContent:''});
  }
  let openFavoriteEditor;
  const profileStars = new Map();
  function placeProfileStars() {
    const view = window.visualViewport;
    const left = view?.offsetLeft || 0, top = view?.offsetTop || 0;
    const right = left + (view?.width || innerWidth), bottom = top + (view?.height || innerHeight);
    for (const entry of profileStars.values()) {
      const profile = entry.profile;
      const r = profile.getBoundingClientRect();
      const x = Math.min(r.right,right)-52, y = Math.max(r.top,top)+8;
      entry.host.hidden = !profile.isConnected || r.width < 52 || r.height < 52 || x < Math.max(left,r.left) || y+44 > Math.min(bottom,r.bottom) || getComputedStyle(profile).visibility === 'hidden';
      entry.host.style.left = x+'px'; entry.host.style.top = y+'px';
    }
  }
  // CC-011 / CC-002: one Cruise Control favorite toggle per profile id, built once, with
  // its listeners attached once. Native Sniffies stars are left untouched.
  const favoriteIcon = saved => saved ? CC_FAVORITE_ICONS.active : CC_FAVORITE_ICONS.inactive;
  function syncFavoriteButtons(profileRecords, ownId, ownProfileRoute) {
    const wantedRecords = new Map();
    for (const item of profileRecords) if (core.validId(item.id) && item.id !== ownId && !ownProfileRoute && !wantedRecords.has(item.id)) wantedRecords.set(item.id,item);
    for (const [id,entry] of profileStars) if (!wantedRecords.has(id)) { entry.host.remove(); profileStars.delete(id); }
    // Remove any Cruise Control star this instance does not own (e.g. left by an earlier run).
    const owned = new Set([...profileStars.values()].map(entry => entry.host));
    for (const stray of document.querySelectorAll('.scf-profile-star-v1')) if (!owned.has(stray)) stray.remove();
    for (const [id,record] of wantedRecords) {
      let entry = profileStars.get(id);
      if (!entry) {
        const starHost = document.createElement('div'); starHost.className = 'scf-profile-star-v1'; starHost.setAttribute('data-cc-control','favorite');
        Object.assign(starHost.style,{position:'fixed',width:'44px',height:'44px',zIndex:'2147483645'});
        const root = starHost.attachShadow({mode:'closed'});
        root.innerHTML = `<style>button{box-sizing:border-box;display:grid;place-items:center;width:42px;height:42px;padding:0;border:0;border-radius:50%;background:#0b1023b3;cursor:pointer;box-shadow:0 3px 12px #0b102366;touch-action:manipulation}img{display:block;width:32px;height:32px;object-fit:contain;pointer-events:none}button:focus-visible{outline:3px solid #ffb547;outline-offset:2px}</style><button type="button" id="favorite-star" aria-label="Save to Cruise Control favorites" aria-pressed="false"><img alt="" width="32" height="32"></button>`;
        entry = {host:starHost,button:root.getElementById('favorite-star'),img:root.querySelector('img'),id,saved:null}; profileStars.set(id,entry);
        // A sibling overlay keeps even capture-phase profile/photo handlers out of the event path.
        for (const type of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend','dblclick']) starHost.addEventListener(type,event => event.stopPropagation());
        entry.button.addEventListener('click',event => { event.preventDefault(); event.stopPropagation(); openFavoriteEditor(entry.id,entry.button,entry.url); });
        document.documentElement.append(starHost);
      }
      entry.profile = record.profile; entry.url = record.url;
      const saved = favorites.some(friend => friend.id === id);
      if (entry.saved !== saved) {
        entry.saved = saved;
        entry.img.src = favoriteIcon(saved);
        entry.button.setAttribute('aria-pressed',String(saved));
        entry.button.setAttribute('aria-label',saved ? 'Cruise Control favorite: saved. Edit or remove' : 'Save to Cruise Control favorites');
      }
    }
    placeProfileStars();
  }
  function syncFavoriteMarkers(mapMarkers, ownId) {
    const saved = new Set(favorites.map(friend => friend.id));
    for (const marker of mapMarkers) {
      const isFavorite = saved.has(marker.id) && marker.id !== ownId && !marker.classList.contains('current-visitor');
      let badge = marker.querySelector(':scope > .scf-favorite-badge');
      if (!isFavorite) { marker.removeAttribute('data-scf-favorite'); badge?.remove(); continue; }
      if (!marker.hasAttribute('data-scf-favorite')) marker.setAttribute('data-scf-favorite','');
      if (!badge) { badge = document.createElement('span'); badge.className = 'scf-favorite-badge'; badge.setAttribute('data-cc-control','favorite-badge'); badge.setAttribute('role','img'); badge.setAttribute('aria-label','Saved friend'); badge.title = 'Saved friend'; marker.append(badge); }
    }
  }
  let starLayoutFrame = 0;
  const scheduleStarLayout = () => { if (!starLayoutFrame) starLayoutFrame = requestAnimationFrame(() => { starLayoutFrame = 0; placeProfileStars(); }); };
  window.addEventListener('scroll',scheduleStarLayout,{capture:true,passive:true});
  window.addEventListener('resize',scheduleStarLayout);
  window.visualViewport?.addEventListener('resize',scheduleStarLayout);
  window.visualViewport?.addEventListener('scroll',scheduleStarLayout);
  onStoreChange(event => {
    if (event.key !== FAVORITES && event.key !== null) return;
    try { favorites = core.sanitizeFavorites(JSON.parse(event.key === null ? null : event.newValue)); renderFavorites(); schedule(); } catch {}
  });

  function schedule() {
    if (timer || !document.body) return;
    timer = setTimeout(() => { timer = null; scan(); },70);
  }
  function scheduleClock() {
    clearTimeout(activityTimer);
    if (enabled && ruleActivityEnabled() && !document.hidden) activityTimer = setTimeout(() => { scan(); },15000);
  }
  // Hide the full map hit area or carousel item, including its focusable controls.
  const hiddenTargets = new Set();
  const previousInert = new WeakMap();
  function mark(element, hide) {
    if (hide) {
      if (!hiddenTargets.has(element)) { previousInert.set(element,element.inert); hiddenTargets.add(element); }
      if (!element.hasAttribute('data-scf-hidden')) element.setAttribute('data-scf-hidden','');
      // Setting inert when it is already set still fires a mutation, which used to
      // retrigger a scan every 70 ms while any profile was hidden.
      if (!element.inert) element.inert = true;
    } else {
      element.removeAttribute('data-scf-hidden');
      if (hiddenTargets.has(element)) element.inert = previousInert.get(element) || false;
      hiddenTargets.delete(element); previousInert.delete(element);
    }
  }
  function mapTarget(marker) {
    return marker.closest('app-cruiser-card') || marker.closest('.maplibregl-marker, .mapboxgl-marker') || marker;
  }
  function visiblePatch(profile) {
    const fields = {};
    for (const [key,testId] of [['age','ageStat'],['height','heightInCmStat'],['weight','weightInKgStat'],['endowment','endowmentStat'],['body','bodyStat'],['position','attitudeStat']]) {
      const el = profile.querySelector(`profile-stats [data-testid="${testId}"]`);
      if (el) fields[key] = el.textContent;
    }
    const patch = core.displayPatch(fields);
    for (const row of profile.querySelectorAll('profile-cruiser-stats-row')) {
      const title = core.normalize(row.querySelector('.profile-cruiser-stats-row-title')?.textContent);
      if (title) noteSeen(fieldDiagnostics.rowTitles,title);
      const badges = [...row.querySelectorAll('profile-cruiser-stats-badge')];
      if (title === 'my comfort levels') {
        if (badges.length) patch.comfort = core.displayComfort(badges.map(b => b.textContent));
        continue;
      }
      const key = core.attributeForTitle(title);
      if (!key || !badges.length) continue;
      const labels = badges.map(b => b.textContent.replace(/\s+/g,' ').trim()).filter(Boolean);
      patch['attr_'+key] = core.attributeValues(key,labels);
      learnValues(key,labels);
    }
    // Location may be a single stat instead of a row (unverified); read it only when its test id says host/travel.
    for (const el of profile.querySelectorAll('profile-stats [data-testid]')) {
      const testId = el.getAttribute('data-testid') || '';
      noteSeen(fieldDiagnostics.statIds,testId);
      if (/host|travel/i.test(testId) && !patch.attr_location) {
        const values = core.attributeValues('location',[el.textContent || '']);
        if (values?.length) patch.attr_location = values;
      }
    }
    return patch;
  }
  // Field names seen on opened profiles (titles and test ids only, never values or names),
  // shown under Technical status so the live Sniffies layout can be checked.
  const fieldDiagnostics = {rowTitles:new Map(),statIds:new Map(),markerTokens:new Map(),pinIcons:new Map()};
  // Once a pin icon has been seen this session, pins without it count as "no" instead of unknown.
  const pinProof = {visiting:false,ptype:false,photo:false};
  function noteSeen(map,key) {
    key = String(key).slice(0,60);
    if (!key || /[0-9a-f]{12,}/i.test(key)) return; // skip anything that looks like an id
    if (map.has(key) || map.size < 60) map.set(key,(map.get(key) || 0)+1);
  }
  // Attribute vocabulary: the option labels Cruise Control has seen, per attribute,
  // with Sniffies' category for each (e.g. Body). No profile ids or names.
  const VALUES = 'sniffies-comfort-filter.attribute-values.v2', OLD_VALUES = 'sniffies-comfort-filter.attribute-values.v1';
  const VOCAB_CAP = 400;
  let vocabulary = {};
  const sanitizeVocabulary = value => {
    const out = {};
    for (const a of core.profileAttributes) {
      if (a.fixed) continue;
      const entries = value && typeof value === 'object' && value[a.key] && typeof value[a.key] === 'object' ? Object.entries(value[a.key]) : [];
      const clean = {};
      for (const [k,entry] of entries.slice(0,VOCAB_CAP)) {
        // v1 stored "key": "Label"; v2 stores "key": {l:"Label", c:"body"}.
        const raw = typeof entry === 'string' ? entry : entry?.l;
        if (typeof raw !== 'string' || raw.length > 60) continue;
        const tag = core.parseTag(typeof entry === 'string' ? entry : (entry.c ? `${entry.c}-${raw}` : raw));
        if (!tag || clean[tag.key]) continue;
        clean[tag.key] = {l:tag.label,c:tag.category || (typeof entry === 'object' && core.knownCategories.includes(entry.c) ? entry.c : '')};
      }
      out[a.key] = clean;
    }
    return out;
  };
  try { vocabulary = sanitizeVocabulary(JSON.parse(store.getItem(VALUES) || store.getItem(OLD_VALUES))); } catch { vocabulary = sanitizeVocabulary(null); }
  let vocabularyTimer = 0;
  function learnValues(key,labels) {
    const attribute = core.attributeByKey.get(key);
    if (!attribute || attribute.fixed) return;
    const bucket = vocabulary[key] || (vocabulary[key] = {});
    let changed = false;
    for (const raw of labels) {
      const tag = core.parseTag(raw);
      if (!tag) continue;
      const prior = bucket[tag.key];
      if (prior) { if (!prior.c && tag.category) { prior.c = tag.category; changed = true; } continue; }
      if (Object.keys(bucket).length >= VOCAB_CAP) continue;
      bucket[tag.key] = {l:tag.label,c:tag.category}; changed = true;
    }
    if (!changed) return;
    clearTimeout(vocabularyTimer);
    vocabularyTimer = setTimeout(() => { try { store.setItem(VALUES,JSON.stringify(vocabulary)); store.removeItem(OLD_VALUES); } catch {} renderRuleBuilder(); },400);
  }
  function learnNetworkValues() {
    const byAttribute = new Map();
    for (const {attribute,raw} of core.drainLabels()) {
      if (!byAttribute.has(attribute)) byAttribute.set(attribute,[]);
      byAttribute.get(attribute).push(raw);
    }
    for (const [attribute,raws] of byAttribute) learnValues(attribute,raws);
  }

  function currentUserId() { return document.querySelector('.marker-container.current-visitor[id]')?.id; }
  function profileIdentity(profile) {
    const routeId = core.routeProfileId(location.pathname);
    if (routeId) return {profile,id:routeId,url:`/profile/${routeId}`};
    const candidate = profile.id.startsWith('profile-') ? profile.id.slice(8) : '';
    const verified = core.validId(candidate) && (networkIds.has(candidate) || known.has(candidate) || document.querySelector(`${markers.split(',').map(selector => `${selector.trim()}[id="${CSS.escape(candidate)}"]`).join(',')}`));
    return verified ? {profile,id:candidate,url:`/profile/${candidate}`} : {profile,id:null,url:null};
  }
  function dedupeProfiles(records) {
    const byId = new Map(), rest = [];
    const area = el => { const r = el.getBoundingClientRect(); return r.width*r.height; };
    for (const record of records) {
      if (!record.id) { rest.push(record); continue; }
      const prior = byId.get(record.id);
      if (!prior || area(record.profile) > area(prior.profile)) byId.set(record.id,record);
    }
    return [...byId.values(),...rest];
  }
  function setPreference(target,value) {
    if (!target) return;
    if (value) target.setAttribute('data-scf-preference',value); else target.removeAttribute('data-scf-preference');
  }
  const messageField = '[data-testid="chatInputComposer"] textarea[data-testid="inputV2TextArea"]';
  let openProfile = '';
  let handledMessageFocus = false;
  function focusProfileMessage(profiles, ownProfileRoute, ownId) {
    if (document.hidden) return;
    const visibleProfiles = profiles.filter(profile => profile.getClientRects().length &&
      !profile.closest('[hidden], [inert], [aria-hidden="true"]') &&
      getComputedStyle(profile).visibility === 'visible');
    const profile = visibleProfiles.length === 1 ? visibleProfiles[0] : null;
    const profileKey = profile && !ownProfileRoute &&
      profile.id !== `profile-${ownId}` ? profile.id : '';
    if (profileKey !== openProfile) {
      openProfile = profileKey;
      handledMessageFocus = false;
    }
    if (!enabled || !profileKey || handledMessageFocus) return;
    const fields = [...profile.closest('app-profile').querySelectorAll(messageField)].filter(field =>
      !field.matches(':disabled, [readonly]') && field.getClientRects().length &&
      !field.closest('[hidden], [inert], [aria-hidden="true"]') &&
      getComputedStyle(field).visibility === 'visible');
    if (fields.length !== 1) return;
    handledMessageFocus = true;
    const active = document.activeElement;
    if (active === document.body || active?.closest(markers)) {
      fields[0].focus({preventScroll:true});
    }
  }
  const highlightedMapMarkers = new Set();
  // CC-012: a separate, non-interactive ring layer concentric with the avatar.
  // It sits outside the avatar's own border so native online/chat borders stay visible.
  const avatarSelector = '.marker-avatar-image, [data-testid="cv-marker-avatar-image"], [data-testid="markerAvatarImage"], img';
  const ringObserver = window.ResizeObserver ? new ResizeObserver(entries => { for (const entry of entries) { const marker = entry.target.closest?.('[data-scf-map-preference]'); if (marker) placeRing(marker); } }) : null;
  const ringAvatars = new WeakMap();
  function placeRing(marker) {
    let ring = marker.querySelector(':scope > .scf-match-ring');
    if (!ring) { ring = document.createElement('span'); ring.className = 'scf-match-ring'; ring.setAttribute('aria-hidden','true'); marker.append(ring); }
    const avatar = marker.querySelector(avatarSelector) || marker;
    if (ringObserver && ringAvatars.get(marker) !== avatar) { ringObserver.observe(avatar); ringAvatars.set(marker,avatar); }
    const a = avatar.getBoundingClientRect(), base = (ring.offsetParent || marker).getBoundingClientRect();
    const gap = 6; // 2px clear of the avatar edge + 4px ring
    const size = Math.max(a.width,a.height);
    const left = Math.round(a.left-base.left+(a.width-size)/2-gap)+'px', top = Math.round(a.top-base.top+(a.height-size)/2-gap)+'px', dim = Math.round(size+gap*2)+'px';
    if (ring.style.left !== left) ring.style.left = left;
    if (ring.style.top !== top) ring.style.top = top;
    if (ring.style.width !== dim) { ring.style.width = dim; ring.style.height = dim; }
  }
  function removeRing(marker) {
    marker.querySelector(':scope > .scf-match-ring')?.remove();
    const avatar = ringAvatars.get(marker);
    if (avatar && ringObserver) ringObserver.unobserve(avatar);
    ringAvatars.delete(marker);
  }
  function scan() {
    if (!document.body) return;
    mount();
    const now = Date.now();
    for (const [id,entry] of known) {
      for (const key of Object.keys(entry.values)) if (now-entry.seen[key] > MAX_AGE_MS) { delete entry.values[key]; delete entry.seen[key]; }
      if (!Object.keys(entry.values).length) known.delete(id);
    }
    const ownId = currentUserId();
    const ownProfileRoute = /\/profiles?\/[^/]+\/me(?:\/|$)|\/profile\/me(?:\/|$)/.test(location.pathname);
    // CC-002: only outermost profile roots count (inner elements such as
    // id="profile-photos" also match the selector), and one record per profile id.
    const profiles = [...document.querySelectorAll(profileRoots)].filter(el => !el.parentElement?.closest(profileRoots));
    focusProfileMessage(profiles,ownProfileRoute,ownId);
    const profileRecords = dedupeProfiles(profiles.map(profileIdentity));
    for (const {profile,id} of profileRecords) {
      if (!id || ownProfileRoute || id === ownId) continue;
      const patch = visiblePatch(profile);
      if (Object.keys(patch).length) note(id,patch);
    }
    const mapMarkers = [...document.querySelectorAll(markers)];
    const iconPositions = new Map();
    for (const marker of mapMarkers) {
      const icons = [...marker.querySelectorAll('app-sexual-position-icon [data-testid]')].map(el => el.getAttribute('data-testid'));
      const position = core.positionFromIcons(icons);
      if (!position) continue;
      if (iconPositions.has(marker.id) && iconPositions.get(marker.id) !== position) iconPositions.set(marker.id,null);
      else iconPositions.set(marker.id,position);
    }
    // CC-010: chat history from marker class names, only when a class names it.
    // 2.2: the same pass reads the pin's icons (globe, mask, check, host) and photo.
    const domChat = new Map(), domPin = new Map();
    for (const marker of mapMarkers) {
      const tokens = new Set(marker.classList), icons = new Set();
      let n = 0;
      for (const el of marker.querySelectorAll('[class]')) { if (n++ > 40) break; for (const t of el.classList) tokens.add(t); }
      n = 0;
      for (const el of marker.querySelectorAll('img,use,[data-testid],[aria-label],[alt],[title],mat-icon')) {
        if (n++ > 40) break;
        for (const attr of ['data-testid','aria-label','alt','title']) { const v = el.getAttribute(attr); if (v) icons.add(v.toLowerCase().slice(0,40)); }
        const src = el.getAttribute('src') || el.getAttribute('href') || el.getAttribute('xlink:href');
        if (src && !src.startsWith('data:')) { const file = src.split(/[?#]/)[0].split('/').pop(); if (file) icons.add(file.toLowerCase().slice(0,40)); }
        if (el.tagName === 'MAT-ICON' && el.textContent.trim().length < 30) icons.add(el.textContent.trim().toLowerCase());
      }
      for (const t of tokens) if (!t.startsWith('scf-')) noteSeen(fieldDiagnostics.markerTokens,t);
      for (const t of icons) noteSeen(fieldDiagnostics.pinIcons,t);
      const status = core.chatStatusFromTokens(tokens);
      if (status !== 'unknown') domChat.set(marker.id,status);
      const signals = core.pinSignals([...tokens,...icons]);
      const photo = [...marker.querySelectorAll('img')].some(img => { const src = img.currentSrc || img.src || ''; const w = img.getBoundingClientRect().width || img.width; return /^https?:/.test(src) && !/\.svg(\?|$)/i.test(src) && !core.pinSignals([src.split('/').pop()]).noPhoto && w >= 20; })
        || [marker,...marker.querySelectorAll('[style*="background"]')].some(el => /url\(["']?https?:/.test(el.style?.backgroundImage || ''));
      const rendered = marker.childElementCount > 0;
      if (signals.visiting) pinProof.visiting = true;
      if (signals.anonymous || signals.verified) pinProof.ptype = true;
      if (photo) pinProof.photo = true;
      const pin = {};
      if (signals.visiting) pin.visiting = true; else if (rendered && pinProof.visiting) pin.visiting = false;
      if (signals.anonymous) pin.ptype = 'anonymous'; else if (signals.verified) pin.ptype = 'verified'; else if (rendered && pinProof.ptype) pin.ptype = 'registered';
      if (photo && !signals.noPhoto) pin.photo = true; else if (signals.noPhoto || (rendered && pinProof.photo)) pin.photo = false;
      if (signals.host || signals.travel) pin.location = [...(signals.host ? ['host'] : []),...(signals.travel ? ['travel'] : [])];
      if (Object.keys(pin).length) domPin.set(marker.id,{...domPin.get(marker.id),...pin});
    }
    const verifiedIds = new Set([...networkIds,...mapMarkers.map(marker => marker.id).filter(core.validId)]);
    const routeId = core.routeProfileId(location.pathname); if (routeId) verifiedIds.add(routeId);
    repairFavoriteLinks(verifiedIds);
    syncFavoriteButtons(profileRecords,ownId,ownProfileRoute);
    syncFavoriteMarkers(mapMarkers,ownId);
    const results = new Map();
    const result = id => {
      const values = {...known.get(id)?.values};
      if (iconPositions.get(id)) values.position = iconPositions.get(id);
      if (values.chat !== 'present' && values.chat !== 'absent' && domChat.has(id)) values.chat = domChat.get(id);
      const pin = domPin.get(id);
      if (pin) {
        for (const key of ['visiting','ptype','photo']) if (values[key] == null && pin[key] !== undefined) values[key] = pin[key];
        if (values.attr_location == null && pin.location) values.attr_location = pin.location;
      }
      if (!results.has(id)) {
        const legacy = core.evaluate(values,config,now);
        const filtered = core.evaluateRuleSet(values,ruleGroups.filters,now,config.missing);
        const top = core.combineScores(core.scoreRules(values,ruleGroups.top,now),core.scoreRanges(values,preferenceRanges.top));
        const bottom = core.combineScores(core.scoreRules(values,ruleGroups.bottom,now),core.scoreRanges(values,preferenceRanges.bottom));
        // Same scoring; only the cut-off is the user's (default: more than 75%).
        top.qualifies = top.total > 0 && top.percentage > thresholds.top;
        bottom.qualifies = bottom.total > 0 && bottom.percentage > thresholds.bottom;
        results.set(id,{chat:values.chat,hide:legacy.hide || filtered.hide,missing:[...new Set([...legacy.missing,...filtered.missing])],reasons:[...new Set([...legacy.reasons,...filtered.reasons])],top,bottom});
      }
      return results.get(id);
    };
    const desiredTargets = new Set();
    const mapPreferences = new Map();
    const seenIds = new Set(), hiddenIds = new Set(), checkedIds = new Set();
    let pinCount = 0, cardCount = 0, loadedCount = 0, mismatchHidden = 0, missingHidden = 0;
    const chatCounts = {present:0,absent:0,unknown:0};
    for (const marker of mapMarkers) {
      const id = marker.id;
      if (!core.validId(id) || marker.classList.contains('current-visitor') || id === ownId) continue;
      if (marker.closest('app-cruiser-card')) cardCount++; else pinCount++;
      seenIds.add(id);
      const r = result(id);
      if (!r.missing.length) checkedIds.add(id);
      if (enabled && r.hide) {
        hiddenIds.add(id);
        if (r.reasons.length) mismatchHidden++;
        else if (r.missing.length) missingHidden++;
        // Mark the inner node as well as its wrapper for older layouts and recycled nodes.
        desiredTargets.add(marker); desiredTargets.add(mapTarget(marker));
      }
      const preference = enabled && !r.hide ? r.top.qualifies && r.bottom.qualifies ? 'both' : r.top.qualifies ? 'top' : r.bottom.qualifies ? 'bottom' : '' : '';
      const card = marker.closest('app-cruiser-card');
      if (card) setPreference(card,preference);
      else if (preference) mapPreferences.set(marker,preference);
    }
    for (const marker of highlightedMapMarkers) {
      if (mapPreferences.has(marker) && marker.isConnected) continue;
      marker.removeAttribute('data-scf-map-preference');
      removeRing(marker);
      highlightedMapMarkers.delete(marker);
    }
    for (const [marker,preference] of mapPreferences) {
      if (marker.getAttribute('data-scf-map-preference') !== preference) {
        marker.setAttribute('data-scf-map-preference',preference);
      }
      highlightedMapMarkers.add(marker);
      placeRing(marker);
    }
    for (const id of seenIds) { const r = result(id), c = r.chat; chatCounts[c === 'present' || c === 'absent' ? c : 'unknown']++; }
    for (const target of [...hiddenTargets]) if (!desiredTargets.has(target)) mark(target,false);
    for (const target of desiredTargets) mark(target,true);
    for (const id of seenIds) if (networkIds.has(id)) loadedCount++;
    for (const {profile,id} of profileRecords) {
      if (!id || id === ownId || ownProfileRoute) { setPreference(profile,''); continue; }
      const r = result(id), preference = enabled && !r.hide ? r.top.qualifies && r.bottom.qualifies ? 'both' : r.top.qualifies ? 'top' : r.bottom.qualifies ? 'bottom' : '' : '';
      setPreference(profile,preference);
    }
    // Opening a profile can supply missing details. Learn them for the map without covering the profile with an alert.
    let pinCounts = {visiting:0,ptype:0,photo:0};
    for (const id of seenIds) { const v = {...known.get(id)?.values,...domPin.get(id)}; for (const k of Object.keys(pinCounts)) if (v[k] != null) pinCounts[k]++; }
    updateUI({pinCounts,shown:seenIds.size-hiddenIds.size,hidden:hiddenIds.size,checked:checkedIds.size,unknown:seenIds.size-checkedIds.size,pinCount,cardCount,loadedCount,mismatchHidden,missingHidden,chatCounts,profileCount:profileRecords.filter(r => r.id).length});
    scheduleClock();
  }
  function setEnabled(value) {
    enabled = value;
    try { store.setItem(PREF,String(enabled)); } catch {}
    scan();
  }
  function saveConfig(value) {
    config = withoutRuleFields(core.sanitizeConfig(value));
    try { store.setItem(SETTINGS,JSON.stringify(config)); } catch {}
    scan();
  }
  function showError(message) {
    const error = shadow.getElementById('error'); error.textContent = message; error.hidden = !message;
  }
  function readForm() {
    // Fields not on the form (Form Builder) keep their saved values.
    const base = activeFormConfig();
    const draft = {...core.defaults(),comfort:{},bodies:[],positions:[],activity:'any',units:displayedUnits,missing:config.missing};
    for (const key of Object.keys(core.ranges)) {
      const els = ['min','max'].map(side => shadow.getElementById(`${key}-${side}`));
      if (els.some(el => !el)) { draft[key] = base[key]; continue; }
      try {
        const inputs = els.map(el => el.value);
        const exact = inputs.map(value => core.toCanonical(key,value,displayedUnits,false));
        if (exact[0] !== null && exact[1] !== null && exact[0] > exact[1]) throw new Error('Minimum cannot exceed maximum.');
        draft[key] = inputs.map(value => core.toCanonical(key,value,displayedUnits));
        if (draft[key][0] !== null && draft[key][1] !== null && draft[key][0] > draft[key][1]) throw new Error('Minimum cannot exceed maximum.');
      } catch (error) { throw new Error(key[0].toUpperCase()+key.slice(1)+': '+error.message); }
    }
    return draft;
  }
  function fillForm(draft = config) {
    if (!shadow) return;
    displayedUnits = draft.units;
    shadow.getElementById('units').value = displayedUnits;
    for (const [index,side] of ['min','max'].entries()) {
      const select = shadow.getElementById(`height-${side}`);
      if (select?.tagName !== 'SELECT') continue;
      select.replaceChildren(new Option(side === 'min' ? 'No min' : 'No max',''));
      const values = displayedUnits === 'imperial'
        ? Array.from({length:85},(_,i) => { const inches=i+24; return `${Math.floor(inches/12)}'${inches%12}"`; })
        : Array.from({length:216},(_,i) => String(i+60));
      for (const value of values) select.add(new Option(displayedUnits === 'imperial' ? value : `${value} cm`,value));
      if (draft.height[index] !== null) {
        const inches = Math.round(draft.height[index]/2.54);
        select.value = displayedUnits === 'imperial' ? `${Math.floor(inches/12)}'${inches%12}"` : String(draft.height[index]);
      }
    }
    for (const key of Object.keys(core.ranges)) {
      for (const [index,side] of ['min','max'].entries()) { const el = shadow.getElementById(`${key}-${side}`); if (el) el.value = core.displayValue(key,draft[key][index],displayedUnits); }
    }
    for (const el of shadow.querySelectorAll('[data-range-label]')) el.textContent = rangeLabel(el.dataset.rangeLabel);
    shadow.getElementById('missing').value = draft.missing;
  }
  function mount() {
    if (!style?.isConnected) {
      style = document.createElement('style'); style.id = 'scf-page-style-v1';
      // Never change a map pin's positioning mode. MapLibre/Mapbox owns that
      // position and transform; overriding it makes badges appear detached while panning.
      style.textContent = `[data-scf-hidden],[data-scf-hidden] *{display:none!important;pointer-events:none!important}.scf-favorite-badge{position:absolute;top:-5px;right:-5px;z-index:5;width:22px;height:22px;border-radius:50%;background:#0b1023b3 url("${CC_FAVORITE_ICONS.active}") center/18px no-repeat;border:0;box-shadow:0 2px 8px #0b102399;font-size:0;pointer-events:none}[data-scf-preference="top"]{outline:3px solid #22d3ee!important;outline-offset:3px!important;box-shadow:0 0 0 5px #3b82f666,0 0 15px 6px #22d3ee66!important}[data-scf-preference="bottom"]{outline:3px solid #a855f7!important;outline-offset:3px!important;box-shadow:0 0 0 5px #a855f766,0 0 15px 6px #a855f766!important}[data-scf-preference="both"]{outline:3px solid #3b82f6!important;outline-offset:3px!important;box-shadow:0 0 0 6px #a855f7,0 0 17px 8px #6e79ff88!important}
        .scf-match-ring{position:absolute;box-sizing:border-box;border-radius:50%;border:4px solid var(--scf-ring-color);box-shadow:0 0 10px 3px var(--scf-ring-glow);pointer-events:none!important;z-index:4;animation:none!important}
        [data-scf-map-preference="top"]{--scf-ring-color:#22d3ee;--scf-ring-glow:#22d3eeaa}
        [data-scf-map-preference="bottom"]{--scf-ring-color:#a855f7;--scf-ring-glow:#a855f7aa}
        [data-scf-map-preference="both"]{--scf-ring-color:#22d3ee;--scf-ring-glow:#6e79ffaa}
        [data-scf-map-preference="both"] > .scf-match-ring{box-shadow:0 0 0 4px #a855f7,0 0 12px 6px var(--scf-ring-glow)}`;
      (document.head || document.documentElement).append(style);
    }
    if (host?.isConnected) return;
    host = document.createElement('div'); host.id = 'scf-controls-v1';
    shadow = host.attachShadow({mode:'closed'});
    const range = (key,label) => `<fieldset class="range"><legend id="${key}-label">${label}</legend><div class="pair">${key === 'height' ? `<select id="${key}-min" aria-label="Minimum ${key}"></select><span>to</span><select id="${key}-max" aria-label="Maximum ${key}"></select>` : `<input id="${key}-min" type="text" inputmode="decimal" placeholder="Minimum" aria-label="Minimum ${key}"><span>to</span><input id="${key}-max" type="text" inputmode="decimal" placeholder="Maximum" aria-label="Maximum ${key}">`}</div></fieldset>`;
    shadow.innerHTML = `
      <style>
        :host{--surface:#f4f6f9;--card:#ffffff;--input:#eef2f6;--input-hover:#e6ebf1;--line:#d6dee8;--edge:#c9d4e2;--text:#17202c;--muted:#5d6878;--faint:#8a95a5;--accent:#0b6fe0;--accent-soft:#e3eefc;--cyan:#06a8c7;--violet:#7c4ddb;--danger:#c2413b;all:initial;position:fixed;right:12px;bottom:calc(72px + env(safe-area-inset-bottom,0px));z-index:2147483646;color:var(--text);font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color-scheme:light}
        *{box-sizing:border-box}button,a,input,select{font:inherit;color:inherit}button{cursor:pointer}[hidden]{display:none!important}
        :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
        svg{display:block}
        /* Floating button: the dial alone, no square backplate or halo. */
        #chip{position:relative;z-index:1;touch-action:none;user-select:none;-webkit-user-select:none;cursor:grab;display:block;margin-left:auto;width:48px;height:48px;padding:0;background:transparent;border:0;border-radius:24%;box-shadow:none}#chip>img{display:block;pointer-events:none;-webkit-user-drag:none;user-select:none;width:48px;height:48px;filter:drop-shadow(0 4px 10px rgba(15,23,42,.35))}#chip-count{position:absolute;right:-6px;top:-7px;min-width:21px;height:21px;padding:0 5px;display:grid;place-items:center;border-radius:11px;background:var(--accent);border:2px solid #fff;color:#fff;font-size:11px;font-weight:800}
        #chip.dragging{cursor:grabbing}#safe-area{position:absolute;visibility:hidden;pointer-events:none;width:0;height:0;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)}
        #panel{position:fixed;width:min(380px,calc(100vw - 20px));max-height:calc(100dvh - 132px - env(safe-area-inset-bottom,0px));background:var(--surface);border:1px solid var(--edge);border-radius:18px;margin-bottom:9px;box-shadow:0 12px 32px rgba(15,23,42,.18);display:flex;flex-direction:column;overflow:hidden}
        header{display:flex;gap:2px;align-items:flex-start;padding:12px 10px 10px 16px;flex-shrink:0;background:var(--card);border-bottom:1px solid var(--line)}.brand{min-width:0;margin-right:auto}.brand h2{font-size:22px;line-height:1.15;margin:0;font-weight:750;letter-spacing:-.01em}.countline{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;margin:3px 0 0}.countline small{color:var(--muted);font-size:9.5px;font-weight:700;letter-spacing:.12em}#status{margin:0;color:var(--muted);font-size:12px}#status b{color:var(--text);font-weight:700}
        .icon-button{display:grid;place-items:center;width:32px;height:32px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--muted)}.icon-button:hover{color:var(--text);background:var(--input)}.icon-button svg{width:17px;height:17px}#toggle[aria-pressed="false"]{color:var(--accent)}
        #scroll{overflow:auto;overscroll-behavior:contain;padding:0 12px 12px;-webkit-overflow-scrolling:touch}
        p{margin:6px 0;color:var(--muted);font-size:12px}.hint{font-size:11.5px;color:var(--muted);margin:4px 0}.hint:empty{display:none}
        .favorites{margin:0 -12px;padding:0 16px;background:var(--card);border-bottom:1px solid var(--line)}.favorites summary{cursor:pointer;min-height:42px;display:flex;align-items:center;gap:8px;list-style:none;font-weight:650}.favorites summary::-webkit-details-marker{display:none}.fav-label{display:flex;align-items:center;gap:6px}.fav-label svg{width:15px;height:15px;color:var(--muted)}.count{min-width:20px;height:18px;padding:0 6px;border-radius:9px;background:var(--input);color:var(--muted);font-size:11px;font-weight:700;display:inline-grid;place-items:center}.fav-chev svg{width:13px;height:13px;transform:rotate(-90deg);color:var(--muted)}.favorites[open] .fav-chev svg{transform:none}#filter-state{margin-left:auto;display:flex;align-items:center;gap:6px;color:var(--muted);font-size:12px;font-weight:600}#filter-state::before{content:"";width:7px;height:7px;border-radius:50%;background:#1f9d55}#filter-state.paused::before{background:var(--faint)}.favorite-row{padding:6px 0}.favorite-row .actions{margin-top:5px;flex-wrap:wrap}#favorites-list{padding-bottom:8px}
        .actions{display:flex;gap:7px}.secondary{flex:1;min-height:34px;border:0;border-radius:9px;padding:6px 10px;background:var(--input);color:var(--text);text-decoration:none;text-align:center;font-size:12px;font-weight:600}
        .tabs{display:flex;gap:3px;margin-top:12px;padding:3px;border-radius:12px;background:#e4e9f0}.tabs button{flex:1 1 auto;min-width:0;height:34px;padding:0 6px;border:0;border-radius:9px;background:transparent;color:var(--muted);font-size:13px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tabs button[aria-selected="true"]{background:#fff;color:var(--accent);box-shadow:0 1px 3px rgba(15,23,42,.12)}
        #mode-hint{display:flex;align-items:center;gap:8px;margin:12px 4px 0;font-size:13px;color:var(--muted)}#mode-hint::before{content:"";flex:none;width:12px;height:12px;border-radius:50%;border:2.5px solid var(--cyan)}#mode-hint[data-group="bottom"]::before{border-color:var(--violet)}
        .threshold{display:grid;grid-template-columns:auto 1fr 3.2em;gap:12px;align-items:center;margin:10px 4px 2px}.threshold label{color:var(--text);font-weight:700;font-size:13px}#threshold-value{color:var(--accent);font-weight:750;font-size:15px;text-align:right}
        .threshold input{-webkit-appearance:none;appearance:none;width:100%;height:6px;border-radius:3px;background:linear-gradient(90deg,var(--accent) var(--fill,55%),#dbe2ea var(--fill,55%));outline-offset:6px}.threshold input::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;border-radius:50%;background:var(--accent);border:0;box-shadow:0 1px 3px rgba(15,23,42,.3)}.threshold input::-moz-range-thumb{width:18px;height:18px;border-radius:50%;background:var(--accent);border:0}
        #form{margin-top:12px}
        .card{display:block;margin-top:10px;padding:12px 12px 6px;border-radius:14px;background:var(--card);box-shadow:0 0 0 1px #e3e8ef}.card-title{margin:0 0 4px;font-size:14.5px;font-weight:750}
        .status-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:12px}.status-grid .field.wide,.status-grid [data-field="visiting"]{grid-column:1/-1}
        .field{padding:6px 0 6px}.field-head{display:flex;align-items:center;gap:6px;min-height:20px;margin:0 0 4px}.field-label{margin:0;color:var(--text);font-size:12px;font-weight:700}.field-remove{margin-left:auto;display:grid;place-items:center;width:22px;height:22px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--faint)}.field-remove:hover{background:var(--input);color:var(--text)}.field-remove svg{width:12px;height:12px}
        .subgroup{margin-top:4px}.subhead{margin:10px 0 0;color:var(--faint);font-size:10.5px;font-weight:750;letter-spacing:.08em;text-transform:uppercase}
        select,input[type=text]{width:100%;min-height:36px;border:0;border-radius:9px;background:var(--input);color:var(--text);padding:7px 10px;font-size:13px}select:hover,input[type=text]:hover{background:var(--input-hover)}input::placeholder{color:var(--faint)}select:focus,input:focus{outline:none;box-shadow:0 0 0 2px #0b6fe055}
        .select-wrap{position:relative}.select-wrap select{-webkit-appearance:none;appearance:none;padding-right:30px}.select-wrap select.unset{color:var(--faint)}.select-wrap svg{position:absolute;right:10px;top:50%;width:14px;height:14px;transform:translateY(-50%);pointer-events:none;color:var(--muted)}
        .switch{display:inline-flex;align-items:center;gap:8px;min-height:36px;cursor:pointer}.switch input{position:absolute;opacity:0;width:1px;height:1px}.track{position:relative;width:38px;height:22px;border-radius:11px;background:#d5dde7;transition:background .15s}.track::after{content:"";position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(15,23,42,.3);transition:transform .15s}.switch input:checked+.track{background:var(--accent)}.switch input:checked+.track::after{transform:translateX(16px)}.switch input:focus-visible+.track{outline:2px solid var(--accent);outline-offset:2px}.switch-text{color:var(--muted);font-size:12px}
        .chips{display:flex;flex-wrap:wrap;gap:6px}.chip{min-height:34px;padding:0 14px;border:0;border-radius:17px;background:var(--input);color:var(--text);font-size:12.5px;font-weight:600}.chip:hover{background:var(--input-hover)}.chip[aria-pressed="true"]{background:var(--accent-soft);color:var(--accent);box-shadow:0 0 0 1.5px var(--accent) inset}
        .chips.segmented{flex-wrap:nowrap;gap:0;padding:3px;border-radius:10px;background:var(--input)}.chips.segmented .chip{flex:1 1 0;min-width:0;border-radius:8px;background:transparent;min-height:30px;padding:0 4px;position:relative}.chips.segmented .chip+.chip::before{content:"";position:absolute;left:0;top:8px;bottom:8px;width:1px;background:#d0d8e2}.chips.segmented .chip[aria-pressed="true"]{background:#fff;box-shadow:0 1px 3px rgba(15,23,42,.14)}.chips.segmented .chip[aria-pressed="true"]::before,.chips.segmented .chip[aria-pressed="true"]+.chip::before{display:none}
        .pair{display:grid;grid-template-columns:minmax(0,1fr) 16px minmax(0,1fr);align-items:center;gap:6px}.pair>span{text-align:center;color:var(--faint);font-size:12px}.bound{position:relative;display:block}.bound span{position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--faint);font-size:11.5px;pointer-events:none}.bound input{padding-left:40px;color:var(--accent);font-weight:650}
        .builder{display:grid;grid-template-columns:8.6em minmax(0,1fr);gap:6px;align-items:center}.builder.single{grid-template-columns:minmax(0,1fr)}.combo{position:relative;min-width:0}.combo-input{padding-right:30px!important}.combo-toggle{position:absolute;right:3px;top:50%;transform:translateY(-50%);width:28px;height:30px;padding:0;border:0;background:transparent;color:var(--muted);display:grid;place-items:center}.combo-toggle svg{width:14px;height:14px}
        .combo-list{max-height:220px;overflow:auto;margin-top:6px;padding:4px;border-radius:10px;background:#fff;box-shadow:0 0 0 1px var(--line),0 8px 20px rgba(15,23,42,.12)}.combo-group{padding:7px 9px 3px;color:var(--faint);font-size:10.5px;font-weight:800;letter-spacing:.07em;text-transform:uppercase}.combo-option{padding:8px 10px;border-radius:7px;font-size:13px;cursor:pointer}.combo-option:hover,.combo-option.active{background:var(--input)}.combo-option.picked::after,.combo-option.picked-not::after{float:right;font-weight:800}.combo-option.picked::after{content:"✓";color:var(--accent)}.combo-option.picked-not::after{content:"✕";color:var(--danger)}.combo-empty{padding:8px 10px;color:var(--muted);font-size:12px}
        .add-field .plus{position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--accent);pointer-events:none}.add-field .plus svg{width:15px;height:15px}#add-field{padding-left:32px;font-weight:650;color:var(--text)}#add-field::placeholder{color:var(--accent);font-weight:650}#builder-bar{margin:6px 0 2px}#builder-bar .hint{margin:6px 2px 0}
        .rule-list:empty{display:none}.rule-list{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}.rule-row{display:inline-flex;align-items:center;gap:2px;max-width:100%;padding:2px 2px 2px 11px;border-radius:15px;background:var(--accent-soft);font-size:12px;color:var(--accent);font-weight:600}.rule-row span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rule-row.not{background:#fbeceb;color:var(--danger)}.rule-remove{display:grid;place-items:center;width:24px;height:24px;padding:0;border:0;border-radius:50%;background:transparent;color:inherit;opacity:.7}.rule-remove:hover{opacity:1}.rule-remove svg{width:11px;height:11px}.more-pills{min-height:28px;padding:0 10px;border:0;border-radius:14px;background:var(--input);color:var(--muted);font-size:12px;font-weight:650}
        details.acc{padding:0}details.acc>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:10px;padding:12px}details.acc>summary::-webkit-details-marker{display:none}.acc-chev svg{width:14px;height:14px;color:var(--muted);transform:rotate(-90deg);transition:transform .15s}details.acc[open] .acc-chev svg{transform:none}.acc-text{display:flex;flex-direction:column;min-width:0;margin-right:auto}.acc-title{font-size:14.5px;font-weight:750}.acc-sub{color:var(--muted);font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.active-count{flex:none;padding:2px 9px;border-radius:10px;background:var(--accent-soft);color:var(--accent);font-size:11px;font-weight:700}.acc-body{padding:0 12px 6px}
        .settings-row{margin:12px 0}.settings-row .field-label{display:block;margin-bottom:5px}.help h3{margin:14px 0 3px;font-size:13px}#settings-view,#help-view{padding-top:6px}
        .seg{display:flex;gap:3px;padding:3px;border-radius:10px;background:var(--input)}.seg button{flex:1 1 0;min-width:0;height:30px;padding:0 6px;border:0;border-radius:8px;background:transparent;color:var(--muted);font-size:12.5px;font-weight:650}.seg button[aria-checked="true"]{background:#fff;color:var(--accent);box-shadow:0 1px 3px rgba(15,23,42,.14)}
        #notice{display:flex;align-items:center;gap:10px;margin:0;padding:9px 14px;background:#1f2937;color:#fff;font-size:12px}#notice span{flex:1}#notice button{border:0;background:transparent;color:#93c5fd;font-weight:750;padding:4px 6px}
        #footer{flex-shrink:0;display:flex;flex-direction:column;padding:10px 14px;background:var(--card);border-top:1px solid var(--line)}#footer .actions{justify-content:space-between;align-items:center}#reset{min-height:36px;padding:0 6px;border:0;background:transparent;color:var(--text);font-weight:650}#apply,#save-friend{min-height:36px;padding:0 18px;border:0;border-radius:10px;background:var(--accent);color:#fff;font-weight:700}#save-friend{flex:1}#error{color:#8a1f1a;background:#fdecea;padding:8px;border-radius:8px;font-size:12px;margin:0 0 8px}
        .diagnostics{margin-top:12px}.diagnostics summary{cursor:pointer;min-height:36px;padding:8px 0}.diagnostics pre{font:11px/1.5 ui-monospace,SFMono-Regular,monospace;white-space:pre-wrap;color:var(--muted);user-select:text}
        #favorite-editor .actions{margin-top:8px}
        @media(max-height:500px){:host{bottom:10px}#panel{max-height:calc(100dvh - 68px)}}
      </style>
      <span id="safe-area" aria-hidden="true"></span><section id="panel" hidden aria-label="Cruise Control settings">
        <header><div class="brand"><h2 id="panel-title">Cruise Control</h2><p class="countline"><small>PRIVATE MAP FILTERS</small><span id="status" role="status" aria-live="polite"></span></p></div><button id="toggle" class="icon-button" type="button" aria-label="Pause Cruise Control" aria-pressed="true">${UI_ICONS.pause}</button><button id="settings-button" class="icon-button" type="button" aria-label="Open settings">${UI_ICONS.settings}</button><button id="help-button" class="icon-button" type="button" aria-label="Open help">${UI_ICONS.help}</button><button id="close" class="icon-button" type="button" aria-label="Close Cruise Control">${UI_ICONS.close}</button></header>
        <div id="favorite-editor" hidden style="padding:16px;overflow:auto"><label class="field-label" for="friend-name">Name for this friend</label><input id="friend-name" type="text" maxlength="80" placeholder="e.g. Alex"><p id="friend-status" role="status" aria-live="polite"></p><div class="actions"><button id="save-friend" type="button">Save friend</button><button id="remove-friend" class="secondary" type="button" hidden>Remove</button></div></div>
        <div id="scroll"><div id="main-view">
          <details class="favorites" id="favorites-section"><summary id="favorites-summary" title="Saved on this device. Saved profiles stay listed even when their pin is hidden."><span class="fav-label">${UI_ICONS.star}Favorites <span id="favorites-count" class="count">0</span><span class="fav-chev">${UI_ICONS.chevron}</span></span><span id="filter-state">Filters active</span></summary><div id="favorites-list"></div><p id="favorites-status" class="hint" role="status" aria-live="polite"></p></details>
          <div class="tabs" role="tablist" aria-label="Rule groups">${Object.entries(groupNames).map(([id,label]) => `<button type="button" role="tab" data-rule-group="${id}" aria-selected="${id === 'filters'}" title="${groupTitles[id]}">${label}</button>`).join('')}</div>
          <p id="mode-hint" hidden></p>
          <div id="threshold-row" class="threshold" hidden><label for="threshold">Highlight above</label><input id="threshold" type="range" min="50" max="95" step="5" value="75"><output id="threshold-value" for="threshold">75%</output></div>
          <div id="form"></div>
        </div><div id="settings-view" hidden><div class="settings-row"><label class="field-label" for="units">Units</label><select id="units"><option value="imperial">Feet / inches · pounds</option><option value="metric">Centimeters · kilograms</option></select></div><div class="settings-row"><label class="field-label" for="missing">When details are missing</label><select id="missing"><option value="show">Keep profiles visible</option><option value="hide">Hide until required details arrive</option></select></div><div class="settings-row"><span class="field-label" id="form-builder-label">Form builder (trial)</span><div class="seg" role="radiogroup" id="form-builder" aria-labelledby="form-builder-label"><button type="button" role="radio" data-value="no" aria-checked="true">Off · full form</button><button type="button" role="radio" data-value="yes" aria-checked="false">On · builder</button></div><p class="hint">On: start from a few fields and add the ones you want. Off: every field, grouped. Your selections stay the same either way.</p></div><button id="reset-position" type="button" class="secondary">Reset button position</button><details class="diagnostics"><summary>Technical status · v2.3.0</summary><pre id="diagnostics"></pre></details></div>
        <div id="help-view" class="help" hidden><h3>Shown and filtered</h3><p>The number on the floating button is how many profiles are still showing. “Filtered” counts profiles Filters hid: they didn’t match, or a detail a filter needs is missing and Settings says to hide those.</p><h3>Edits apply live</h3><p>Every choice applies as you make it. Typed ranges apply after a short pause, or on Enter; an unfinished range keeps the last valid one. Done just closes the drawer. Reset clears the current tab’s selections and keeps your fields.</p><h3>Filters, Top Match and Bottom Match</h3><p>Filters decides which profiles show. Top Match and Bottom Match never hide anyone: a shown profile whose match percentage is above the slider gets a ring (cyan for Top, violet for Bottom). Top and Bottom are positions. All three tabs share the same fields, each with its own selections.</p><h3>Status &amp; account</h3><p>Online status and Chat history leave profiles unrestricted until you choose a value. Require photos off means no constraint. Host and Travel together match either. Visiting and profile type come from the map pin (a globe marks a visitor; a mask anonymous; a check verified). Chat history only uses whether you’ve chatted; messages are never read.</p><h3>Choosing tags</h3><p>Options come from profiles you’ve opened. Within a field, any chosen option matches; every field you use must match. Has / Doesn’t have: choosing the opposite for the same tag replaces it. A missing tag is not proof of anything about a person.</p><h3>Form builder (trial)</h3><p>Settings → Form builder shows only the fields you add with “Add a filter…” on the Filters tab. Removing a field clears it on every tab; Undo brings it back.</p><h3>Favorites</h3><p>Saved on this device. Saved profiles stay listed even when their pin is hidden. The gradient star in a profile’s corner is Cruise Control’s own favorite; Sniffies’ own favorite button is separate.</p><h3>Privacy</h3><p>Cruise Control uses information already delivered to this browser. It makes no additional profile requests and uploads nothing.</p><h3>Moving the button</h3><p>Drag the floating button, or focus it and use Alt plus an arrow key.</p></div></div>
        <div id="notice" role="status" hidden><span></span><button type="button" id="undo">Undo</button></div>
        <div id="footer"><p id="error" role="alert" hidden></p><div class="actions"><button id="reset" type="button">Reset</button><button id="apply" type="button">Done</button></div></div>
      </section><button id="chip" title="Drag to move; tap to open Cruise Control" type="button" aria-label="Open Cruise Control" aria-expanded="false" aria-controls="panel"><img src="${CC_ICONS.filter}" alt="" draggable="false"><span id="chip-count" hidden>0</span></button>`;
    document.documentElement.append(host);
    const positionControls = enableMovingButton();
    let editingFriend = null, returnFocus = null;
    const showView = view => {
      for (const id of ['main','settings','help']) shadow.getElementById(id+'-view').hidden = id !== view;
      shadow.getElementById('footer').hidden = view !== 'main';
      shadow.getElementById('panel-title').textContent = view === 'main' ? 'Cruise Control' : view[0].toUpperCase()+view.slice(1);
    };
    const showPanel = (value, mode = 'filters') => {
      const editing = value && mode === 'favorite';
      shadow.getElementById('scroll').hidden = editing;
      shadow.getElementById('footer').hidden = editing;
      shadow.getElementById('favorite-editor').hidden = !editing;
      shadow.getElementById('panel-title').textContent = editing ? 'Save profile' : 'Cruise Control';
      shadow.getElementById('panel').setAttribute('aria-label',editing ? 'Save profile' : 'Cruise Control settings');
      if (!editing) editingFriend = null;
      panelOpen = value;
      shadow.getElementById('panel').hidden = !value;
      shadow.getElementById('chip').setAttribute('aria-expanded',String(value));
      if (value && !editing) { showView('main'); fillForm(activeFormConfig()); showError(''); shadow.getElementById('close').focus(); }
      else if (!value) { (returnFocus?.isConnected ? returnFocus : shadow.getElementById('chip')).focus(); returnFocus = null; }
      positionControls();
    };
    openFavoriteEditor = (id, trigger, url) => {
      editingFriend = id; returnFocus = trigger;
      shadow.getElementById('favorite-editor').dataset.url = url || '';
      const friend = favorites.find(item => item.id === id);
      shadow.getElementById('friend-name').value = friend?.name || '';
      shadow.getElementById('friend-status').textContent = '';
      shadow.getElementById('remove-friend').hidden = !friend;
      showPanel(true,'favorite');
      shadow.getElementById('friend-name').focus();
    };
    shadow.getElementById('save-friend').addEventListener('click',() => {
      if (editingFriend && saveFriend(editingFriend,shadow.getElementById('friend-name').value,shadow.getElementById('friend-status'),shadow.getElementById('favorite-editor').dataset.url)) { scan(); showPanel(false); }
    });
    shadow.getElementById('remove-friend').addEventListener('click',() => {
      if (editingFriend && writeFavorites(favorites.filter(item => item.id !== editingFriend),shadow.getElementById('friend-status'))) { scan(); showPanel(false); }
    });
    shadow.getElementById('friend-name').addEventListener('keydown',event => { if (event.key === 'Enter') { event.preventDefault(); shadow.getElementById('save-friend').click(); } });
    // Keyboard events too, so Sniffies' own shortcuts never see (or swallow) typing in the panel.
    for (const type of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend','click','dblclick','keydown','keyup','keypress','input','beforeinput']) host.addEventListener(type,event => event.stopPropagation());
    shadow.getElementById('chip').addEventListener('click',() => { returnFocus = null; showPanel(editingFriend ? true : !panelOpen); });
    shadow.getElementById('close').addEventListener('click',() => showPanel(false));
    shadow.getElementById('toggle').addEventListener('click',() => setEnabled(!enabled));
    shadow.getElementById('settings-button').addEventListener('click',() => showView(shadow.getElementById('settings-view').hidden ? 'settings' : 'main'));
    shadow.getElementById('help-button').addEventListener('click',() => showView(shadow.getElementById('help-view').hidden ? 'help' : 'main'));
    for (const tab of shadow.querySelectorAll('[data-rule-group]')) tab.addEventListener('click',() => { activeRuleGroup = tab.dataset.ruleGroup; renderForm(); fillForm(activeFormConfig()); });
    shadow.getElementById('threshold').addEventListener('input',event => { if (activeRuleGroup !== 'filters') saveThreshold(activeRuleGroup,Number(event.target.value)); });
    shadow.getElementById('apply').addEventListener('click',() => { clearTimeout(rangeTimer); if (applyRanges(true)) showPanel(false); });
    for (const b of shadow.querySelectorAll('#form-builder [data-value]')) b.addEventListener('click',() => {
      const on = b.dataset.value === 'yes';
      if (on === form.on) return;
      // Fields that already hold a value stay on the form, so nothing filters out of sight.
      saveForm(on ? {on,fields:[...form.fields,...FIELDS.filter(f => !form.fields.includes(f.id) && fieldHasValue(f)).map(f => f.id)]} : {...form,on});
    });
    shadow.getElementById('undo').addEventListener('click',() => { const bar = shadow.getElementById('notice'); bar.hidden = true; bar._undo?.(); });
    // Reset clears the selections on the current tab only; the field list stays.
    shadow.getElementById('reset').addEventListener('click',() => {
      clearTimeout(rangeTimer);
      const next = structuredClone(ruleGroups);
      if (activeRuleGroup === 'filters') { saveConfig({...withoutRuleFields(core.defaults()),units:config.units,missing:config.missing}); next.filters = [{condition:'not',attribute:'comfort:pnp'}]; }
      else { const ranges = structuredClone(preferenceRanges); ranges[activeRuleGroup] = emptyRanges(); savePreferenceRanges(ranges); next[activeRuleGroup] = []; }
      saveRuleGroups(next); fillForm(activeFormConfig()); showError('');
    });
    shadow.getElementById('units').addEventListener('change',event => {
      try {
        const unit = event.target.value, draft = readForm();
        // A native select can briefly report no value while its options are
        // being rebuilt. Preserve the saved height in that transition.
        draft.height = draft.height.map((value,index) => value ?? config.height[index]);
        draft.units = unit; fillForm(draft);
        if (activeRuleGroup !== 'filters') { const next=structuredClone(preferenceRanges); for (const key of Object.keys(core.ranges)) next[activeRuleGroup][key]=draft[key]; savePreferenceRanges(next); }
        saveConfig({...config,units:unit}); showError('');
      }
      catch (error) { event.target.value = displayedUnits; showError(error.message); }
    });
    shadow.getElementById('missing').addEventListener('change',event => saveConfig({...config,missing:event.target.value}));
    shadow.addEventListener('keydown',event => { if (event.key === 'Escape' && panelOpen) showPanel(false); });
    // The photo field is now a switch (on = require photos); an old "No photo" rule would be invisible, so drop it.
    if (Object.values(ruleGroups).some(rules => rules.some(r => r.attribute === 'photo:no'))) saveRuleGroups(Object.fromEntries(Object.entries(ruleGroups).map(([g,rules]) => [g,rules.filter(r => r.attribute !== 'photo:no')])));
    if (form.on) form.fields = [...form.fields,...FIELDS.filter(f => !form.fields.includes(f.id) && fieldHasValue(f)).map(f => f.id)];
    renderForm();
    renderFavorites();
  }
  function updateUI({pinCounts,shown,hidden,checked,unknown,pinCount,cardCount,loadedCount,mismatchHidden,missingHidden,chatCounts,profileCount}) {
    const text = (id,value) => { const el = shadow.getElementById(id); if (el.textContent !== value) el.textContent = value; };
    shadow.getElementById('chip').setAttribute('aria-label',enabled ? `Open Cruise Control; ${shown} shown, ${hidden} filtered` : 'Open Cruise Control; filtering paused');
    // The badge counts profiles still showing (capped so it stays a small dot).
    const chipCount = shadow.getElementById('chip-count');
    text('chip-count',shown > 99 ? '99+' : String(shown)); chipCount.hidden = !enabled || shown+hidden === 0;
    const toggleIcon = enabled ? 'pause' : 'play';
    if (shadow.getElementById('toggle').dataset.icon !== toggleIcon) { shadow.getElementById('toggle').innerHTML = UI_ICONS[toggleIcon]; shadow.getElementById('toggle').dataset.icon = toggleIcon; }
    shadow.getElementById('toggle').setAttribute('aria-pressed',String(enabled));
    shadow.getElementById('toggle').setAttribute('aria-label',enabled ? 'Pause Cruise Control' : 'Resume Cruise Control');
    const state = shadow.getElementById('filter-state');
    text('filter-state',enabled ? 'Filters active' : 'Paused'); state.classList.toggle('paused',!enabled);
    const statusText = enabled ? `${shown} profiles shown · ${hidden} filtered` : 'Paused · all profiles shown';
    const statusEl = shadow.getElementById('status');
    if (statusEl.textContent !== statusText) { statusEl.innerHTML = ''; const b = document.createElement('b'); b.textContent = enabled ? `${shown} profiles shown` : 'Paused'; statusEl.append(b,enabled ? ` · ${hidden} filtered` : ' · all profiles shown'); }
    const detail = !enabled ? 'Filters and highlights are off.'
      : checked+unknown ? (hidden ? `Filtered: ${mismatchHidden} didn’t match${missingHidden ? ` · ${missingHidden} missing details` : ''}` : 'Nothing filtered right now.')
      : networkSeen ? 'Waiting for profiles on the map.' : 'Waiting for profile info. Refresh Sniffies once after installing.';
    if (statusEl.title !== detail) statusEl.title = detail;
    const list = map => [...map.keys()].sort().join(', ') || 'none yet';
    text('diagnostics',`Version: 2.3.0
Map pins found: ${pinCount}
Photo cards found: ${cardCount}
Profiles matched to loaded data: ${loadedCount}
Profiles fully checked: ${checked}
Profiles missing details: ${unknown}
Profiles hidden: ${hidden}
Data responses: ${diagnostics.fetch} fetch / ${diagnostics.xhr} XHR / ${diagnostics.socket} live
Oversized responses skipped: ${diagnostics.tooLarge}
Chat history on map: ${chatCounts.present} with / ${chatCounts.absent} without / ${chatCounts.unknown} unknown
Favorite controls: ${profileStars.size} for ${profileCount} open profile${profileCount === 1 ? '' : 's'}
Favorite icon (saved): ${CC_FAVORITE_ICONS.activeSource}
Profile rows seen: ${list(fieldDiagnostics.rowTitles)}
Profile stat ids seen: ${list(fieldDiagnostics.statIds)}
Map marker classes seen: ${list(fieldDiagnostics.markerTokens)}
Map pin icons seen: ${list(fieldDiagnostics.pinIcons)}
Pin details read: visiting ${pinCounts.visiting} / profile type ${pinCounts.ptype} / photo ${pinCounts.photo} of ${shown+hidden}`);

  }
  function start() {
    scan();
    observer = new MutationObserver(records => { if (records.some(record => record.target !== host && !host?.contains(record.target))) schedule(); });
    observer.observe(document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['id','data-testid','disabled','readonly','hidden','inert','aria-hidden']});
  }
  onStoreChange(event => {
    if (event.key === PREF) { enabled = event.newValue !== 'false'; schedule(); }
    if (event.key === SETTINGS) { try { config = withoutRuleFields(core.sanitizeConfig(JSON.parse(event.newValue))); fillForm(); schedule(); } catch {} }
    if (event.key === RULES) { try { ruleGroups = core.sanitizeRuleGroups(JSON.parse(event.newValue)); renderRuleBuilder(); schedule(); } catch {} }
    if (event.key === FORM) { try { form = sanitizeForm(JSON.parse(event.newValue)); renderForm(); } catch {} }
    if (event.key === THRESHOLD) { try { thresholds = sanitizeThresholds(JSON.parse(event.newValue)); renderModeHint(); schedule(); } catch {} }
    if (event.key === PREFERENCE_RANGES) { try { preferenceRanges = sanitizePreferenceRanges(JSON.parse(event.newValue)); fillForm(activeFormConfig()); schedule(); } catch {} }
  });
  window.addEventListener('offline',invalidatePresence);
  window.addEventListener('pageshow',schedule);
  window.addEventListener('popstate',schedule);
  document.addEventListener('visibilitychange',() => { if (!document.hidden) schedule(); else clearTimeout(activityTimer); });
  bridgeHandler = receiveBridge;
  pendingBridge.splice(0).forEach(receiveBridge);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
};

if (window.top === window.self && !window.__cruiseControlStarted) {
  window.__cruiseControlStarted = true;
  document.addEventListener('cc-bridge-v1',event => bridgeHandler(event.detail));
  loadStore().then(runCruiseControl,runCruiseControl);
}

})();
