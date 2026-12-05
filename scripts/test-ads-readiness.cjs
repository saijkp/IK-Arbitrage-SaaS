const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '../ik-v4');
const source = fs.readFileSync(path.join(root, 'lead-source.js'), 'utf8');
const campaign = '?utm_source=google&utm_medium=cpc&utm_campaign=123&utm_content=456&gclid=TEST';
const expected = 'google-ads | campaign 123 | adgroup 456 | gclid TEST';
function page(search, consent, saved, blocked = false) {
  const listeners = {}, field = { value: '' }, storage = new Map(saved ? [['ik_lead_source', saved]] : []);
  let reads = 0, writes = 0;
  const context = { URLSearchParams, location: { search }, window: { _ikGtmLoaded: consent, addEventListener() {} },
    document: { addEventListener: (name, fn, capture) => { listeners[name] = fn; if (name === 'submit') assert.equal(capture, true); } },
    sessionStorage: { getItem(key) { reads++; if (blocked) throw Error(); return storage.get(key) || null; }, setItem(key, value) { writes++; if (blocked) throw Error(); storage.set(key, value); } } };
  vm.runInNewContext(source, context);
  return { context, storage, counts: () => [reads, writes], click: () => listeners.click(), submit(name = 'sourcing-brief') {
    // Real forms here contain an input called "name", which shadows form.name.
    listeners.submit({ target: { name: { tagName: 'INPUT' }, getAttribute: attr => attr === 'name' ? name : null, elements: { namedItem: () => field } } }); return field.value;
  } };
}
for (const consent of [true, false]) {
  const p = page(campaign, consent);
  for (const name of ['sourcing-brief', 'package-brief', 'trade-catalogue', 'guide-download', 'shipping-quote']) assert.equal(p.submit(name), expected);
  assert(p.submit().includes('TEST'));
  if (!consent) assert.deepEqual(p.counts(), [0, 0]);
  assert.equal(page('', consent).submit(), 'direct/organic');
}
const accepted = page(campaign, false); accepted.context.window._ikGtmLoaded = true; accepted.click();
const saved = accepted.storage.get('ik_lead_source');
assert.equal(page('?utm_campaign=later', true, saved).submit(), expected);
assert.equal(page('', true, saved).submit(), expected);
assert.equal(page('', false, saved).submit(), 'direct/organic');
assert.equal(page(campaign, true, null, true).submit(), expected);
assert.equal(page(campaign, true, '{invalid').submit(), expected);
assert.equal(page('?utm_source=newsletter&utm_medium=email&utm_campaign=spring', false).submit(), 'utm: newsletter / email / spring');
assert.equal(page('?gbraid=abc&wbraid=xyz', false).submit(), 'google-ads | gbraid abc | wbraid xyz');
assert.equal(page('?gbraid=TEST', false).submit(), 'google-ads | gbraid TEST');
for (const query of ['?gclid=<script>', '?gclid=' + 'a'.repeat(201), '?utm_source=' + 'a'.repeat(101), '?utm_source=%3Cb%3E', '?utm_campaign=a%0Ab', '?utm_source=a%0A', '?gclid=a%0D', '?unknown=anything']) assert.equal(page(query, true).submit(), 'direct/organic');
assert.equal(page('?gclid=' + 'a'.repeat(200), false).submit(), 'google-ads | gclid ' + 'a'.repeat(200));
assert.equal(page('?utm_source=a%2Bb._-+c', false).submit(), 'utm: a+b._- c');
// Lock the sauna landing page intent and canonical.
{
  const html = fs.readFileSync(path.join(root, 'sauna-sourcing-china.html'), 'utf8');
  assert.equal(html.match(/<h1>(.*?)<\/h1>/)[1], 'Saunas from China, Delivered to the UK');
  assert.equal(html.match(/<link href="([^"]+)" rel="canonical"/)[1], 'https://ikeng.co.uk/sauna-sourcing-china.html');
  const faq = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1])).find(s => s['@type'] === 'FAQPage');
  const visible = html.match(/<section aria-labelledby="faq">([\s\S]*?)<\/section>/)[1];
  const plain = text => text.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&');
  assert.deepEqual([...visible.matchAll(/<h3>(.*?)<\/h3><p>(.*?)<\/p>/g)].map(m => [plain(m[1]), plain(m[2])]), faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), 'Sauna FAQ matches schema');
}
const htmlFiles = fs.readdirSync(root).filter(name => name.endsWith('.html'));
const accommodationGuides = ['hmo-kitchen-cost.html', 'student-room-furniture-cost-per-bed.html', 'serviced-apartment-furnishing-timeline.html'];
for (const file of accommodationGuides) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  assert(html.match(/<title>(.*?)<\/title>/)[1].length <= 60, file + ': title length');
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  for (const type of ['Article', 'FAQPage', 'BreadcrumbList']) assert(schemas.some(s => s['@type'] === type), file + ': ' + type);
  const article = schemas.find(s => s['@type'] === 'Article');
  assert.equal(article.mainEntityOfPage, 'https://ikeng.co.uk/' + file);
  assert.equal(article.datePublished, '2026-11-22');
  const faq = schemas.find(s => s['@type'] === 'FAQPage');
  assert(faq.mainEntity.length >= 4 && faq.mainEntity.length <= 6);
  const visible = html.match(/<section aria-label="Frequently asked questions">([\s\S]*?)<\/section>/)[1];
  const decode = s => s.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  assert.deepEqual([...visible.matchAll(/<h3>(.*?)<\/h3><p>(.*?)<\/p>/g)].map(m => [decode(m[1]), decode(m[2])]), faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), file + ': visible FAQ matches schema');
  for (const discovery of ['guides.html', 'sitemap.xml', 'llms.txt']) assert(fs.readFileSync(path.join(root, discovery), 'utf8').includes(file), file + ': ' + discovery);
  const redirects = fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8');
  assert(redirects.includes('from = "/' + file.replace('.html', '') + '"\n  to = "/' + file + '"\n  status = 301\n  force = true'), file + ': explicit redirect');
  const incoming = htmlFiles.filter(other => other !== file && /<section class="related-guides"[\s\S]*?<\/section>/.exec(fs.readFileSync(path.join(root, other), 'utf8'))?.[0].includes('href="/' + file + '"'));
  assert(incoming.length >= 2, file + ': incoming related-guide links');
}
// Sauna buying guides follow the existing guide metadata, FAQ and discovery checks.
const saunaGuides = ['outdoor-sauna-planning-permission-uk.html', 'sauna-electrical-requirements-uk.html', 'barrel-vs-cabin-vs-infrared-sauna.html', 'buying-a-sauna-from-china-what-to-check.html'];
for (const file of saunaGuides) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const decode = text => text.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
  const title = decode(html.match(/<title>(.*?)<\/title>/)[1]);
  const description = decode(html.match(/<meta content="([^"]+)" name="description"/)[1]);
  assert(description.length > 0 && description.length <= 155, file + ': description length');
  for (const [attribute, field, expectedValue] of [['property', 'og:title', title], ['name', 'twitter:title', title], ['property', 'og:description', description], ['name', 'twitter:description', description], ['property', 'og:url', 'https://ikeng.co.uk/' + file]]) {
    assert.equal(decode(html.match(new RegExp('<meta content="([^"]+)" ' + attribute + '="' + field + '"'))[1]), expectedValue, file + ': ' + field);
  }
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  for (const type of ['Article', 'BreadcrumbList', 'FAQPage']) assert.equal(schemas.filter(s => s['@type'] === type).length, 1, file + ': ' + type);
  const article = schemas.find(s => s['@type'] === 'Article');
  assert.equal(article.datePublished, '2026-11-22');
  assert.equal(article.mainEntityOfPage, 'https://ikeng.co.uk/' + file);
  assert.equal(article.publisher['@id'], 'https://ikeng.co.uk/#organization');
  const breadcrumb = schemas.find(s => s['@type'] === 'BreadcrumbList').itemListElement;
  assert.deepEqual(breadcrumb.map(b => b.item), ['https://ikeng.co.uk/', 'https://ikeng.co.uk/guides.html', 'https://ikeng.co.uk/' + file]);
  const faq = schemas.find(s => s['@type'] === 'FAQPage');
  assert(faq.mainEntity.length >= 3 && faq.mainEntity.length <= 5);
  const visible = html.match(/<section aria-label="Frequently asked questions">([\s\S]*?)<\/section>/)[1];
  assert.deepEqual([...visible.matchAll(/<h3>(.*?)<\/h3><p>(.*?)<\/p>/g)].map(m => [decode(m[1]), decode(m[2])]), faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), file + ': visible FAQ matches schema');
  for (const discovery of ['guides.html', 'sauna-sourcing-china.html', 'sitemap.xml', 'llms.txt']) assert(fs.readFileSync(path.join(root, discovery), 'utf8').includes(file), file + ': ' + discovery);
  const related = html.match(/<section class="related-guides"[\s\S]*?<\/section>/)[0];
  for (const other of saunaGuides.filter(other => other !== file)) assert(related.includes('href="/' + other + '"'), file + ': related ' + other);
  assert(related.includes('href="/sauna-sourcing-china.html"'));
  assert(html.includes('<h2>Looking for a sauna?</h2>'));
  const whatsapp = html.match(/href="(https:\/\/wa.me\/[^"]+\?text=[^"]+)"/)[1];
  assert.equal(new URL(whatsapp).searchParams.get('text'), "Hi IK ENG, I'm interested in a sauna from China");
}


// Hospitality package intent locks and hospitality/pergola guide checks.
const hospitalityPergolaPages = {
  "hotel-refurbishment-furniture-packages": {
    "title": "Hotel Refurbishment Furniture Packages (10–40 Rooms) | IK ENG",
    "h1": "Hotel Refurbishment Furniture Packages, Made to Your Room Specification",
    "wa": "Hi IK ENG, I'm planning a hotel room refurbishment",
    "landing": true
  },
  "holiday-let-furniture-packages": {
    "title": "Holiday Let Furniture Packages from China | IK ENG",
    "h1": "Holiday Let Furniture Packages, Room by Room",
    "wa": "Hi IK ENG, I'm furnishing a holiday let",
    "landing": true
  },
  "hotel-room-refurbishment-furniture-checklist": {
    "title": "Hotel Room Refurbishment: Furniture Checklist & Timeline | IK ENG",
    "h1": "Hotel Room Refurbishment Furniture Checklist",
    "wa": "Hi IK ENG, I'm planning a hotel room refurbishment",
    "landing": false
  },
  "hotel-holiday-let-furniture-fire-safety": {
    "title": "Fire Safety Rules for Hotel & Holiday Let Furniture (UK) | IK ENG",
    "h1": "Fire Safety for Hotel and Holiday Let Furniture in the UK",
    "wa": "Hi IK ENG, I'm planning furniture for guest accommodation",
    "landing": false
  },
  "how-to-furnish-a-holiday-let": {
    "title": "How to Furnish a Holiday Let: What to Buy & What Guests Expect | IK ENG",
    "h1": "How to Furnish a Holiday Let",
    "wa": "Hi IK ENG, I'm furnishing a holiday let",
    "landing": false
  },
  "pergola-planning-permission-uk": {
    "title": "Do You Need Planning Permission for a Pergola? (UK) | IK ENG",
    "h1": "Pergola Planning Permission in the UK",
    "wa": "Hi IK ENG, I'm interested in an aluminium pergola from China",
    "landing": false
  },
  "louvred-vs-fixed-vs-retractable-pergola": {
    "title": "Louvred vs Fixed vs Retractable Pergola: Which to Choose? | IK ENG",
    "h1": "Louvred, Fixed-Roof or Retractable Pergola?",
    "wa": "Hi IK ENG, I'm interested in an aluminium pergola from China",
    "landing": false
  },
  "buying-aluminium-pergola-from-china-what-to-check": {
    "title": "Buying an Aluminium Pergola from China: What to Check | IK ENG",
    "h1": "Buying an Aluminium Pergola from China: What to Check",
    "wa": "Hi IK ENG, I'm interested in an aluminium pergola from China",
    "landing": false
  }
};
const hospitalityGuides = ['hotel-room-refurbishment-furniture-checklist', 'hotel-holiday-let-furniture-fire-safety', 'how-to-furnish-a-holiday-let'];
const pergolaGuides = ['pergola-planning-permission-uk', 'louvred-vs-fixed-vs-retractable-pergola', 'buying-aluminium-pergola-from-china-what-to-check'];
const packagePages = ['hotel-refurbishment-furniture-packages', 'holiday-let-furniture-packages'];
for (const [slug, intent] of Object.entries(hospitalityPergolaPages)) {
  const file = slug + '.html';
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const decode = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const url = 'https://ikeng.co.uk/' + file;
  assert.equal(decode(html.match(/<title>(.*?)<\/title>/)[1]), intent.title, file + ': title lock');
  assert.equal(decode(html.match(/<h1>(.*?)<\/h1>/)[1]), intent.h1, file + ': H1 lock');
  assert.equal(html.match(/<link href="([^"]+)" rel="canonical"/)[1], url, file + ': canonical lock');
  const description = decode(html.match(/<meta content="([^"]+)" name="description"/)[1]);
  assert(description.length > 0 && description.length <= 155, file + ': description length');
  for (const [attribute, field, expectedValue] of [['property', 'og:title', intent.title], ['name', 'twitter:title', intent.title], ['property', 'og:description', description], ['name', 'twitter:description', description], ['property', 'og:url', url]]) {
    assert.equal(decode(html.match(new RegExp('<meta content="([^"]+)" ' + attribute + '="' + field + '"'))[1]), expectedValue, file + ': ' + field);
  }
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  for (const type of [intent.landing ? 'Service' : 'Article', 'FAQPage', 'BreadcrumbList']) assert.equal(schemas.filter(s => s['@type'] === type).length, 1, file + ': ' + type);
  const primary = schemas.find(s => s['@type'] === (intent.landing ? 'Service' : 'Article'));
  if (intent.landing) {
    assert.equal(primary.provider['@id'], 'https://ikeng.co.uk/#organization');
    assert.equal(primary.areaServed, 'GB');
    assert(html.includes('class="hero-cta"'), file + ': immediate brief and WhatsApp buttons');
    const template = fs.readFileSync(path.join(root, 'sauna-sourcing-china.html'), 'utf8');
    assert.equal(html.match(/<style>[\s\S]*?<\/style>/)[0], template.match(/<style>[\s\S]*?<\/style>/)[0], file + ': template CSS');
    assert.equal(html.match(/<div class="facts">[\s\S]*?<\/div>/)[0], template.match(/<div class="facts">[\s\S]*?<\/div>/)[0], file + ': facts block');
  } else {
    assert.equal(primary.datePublished, '2026-11-22');
    assert.equal(primary.mainEntityOfPage, url);
    assert.equal(primary.publisher['@id'], 'https://ikeng.co.uk/#organization');
  }
  const breadcrumb = schemas.find(s => s['@type'] === 'BreadcrumbList').itemListElement;
  assert.deepEqual(breadcrumb.map(b => b.item), ['https://ikeng.co.uk/', ...(intent.landing ? [] : ['https://ikeng.co.uk/guides.html']), url]);
  const faq = schemas.find(s => s['@type'] === 'FAQPage');
  assert(faq.mainEntity.length >= (intent.landing ? 4 : 3) && faq.mainEntity.length <= 5);
  const visible = html.match(/<section aria-label="Frequently asked questions">([\s\S]*?)<\/section>/)[1];
  assert.deepEqual([...visible.matchAll(/<h3>(.*?)<\/h3><p>(.*?)<\/p>/g)].map(m => [decode(m[1]), decode(m[2])]), faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), file + ': visible FAQ matches schema');
  for (const whatsapp of html.matchAll(/href="(https:\/\/wa.me\/[^"]+\?text=[^"]+)"/g)) assert.equal(new URL(whatsapp[1]).searchParams.get('text'), intent.wa, file + ': WhatsApp prefill');
  for (const discovery of ['sitemap.xml', 'llms.txt', ...(intent.landing ? ['index.html'] : ['guides.html'])]) assert(fs.readFileSync(path.join(root, discovery), 'utf8').includes(file), file + ': ' + discovery);
  const related = html.match(/<section class="related-guides"[\s\S]*?<\/section>/)[0];
  const group = pergolaGuides.includes(slug) ? [...pergolaGuides, 'pergola-sourcing-china'] : [...hospitalityGuides, ...packagePages];
  for (const other of group.filter(x => x !== slug)) assert(related.includes('href="/' + other + '.html"'), file + ': related ' + other);
  if (pergolaGuides.includes(slug)) {
    assert(html.includes('<h2>Planning a pergola?</h2>'));
    assert(html.includes('class="btn btn-primary" href="/pergola-sourcing-china.html"'));
    assert(fs.readFileSync(path.join(root, 'pergola-sourcing-china.html'), 'utf8').includes(file));
  }
}

const broken = [];
const shippingGuides = ['ship-from-alibaba-to-uk.html', 'lcl-vs-fcl-shipping.html', 'what-is-ddp-shipping.html', 'china-to-uk-shipping-costs-explained.html', 'freight-forwarder-vs-shipping-agent.html', 'how-to-import-furniture-from-china-to-uk.html', 'eori-number-for-importing-from-china.html', 'uk-customs-clearance-for-goods-from-china.html'];
const newGuides = ['kitchen-cabinets-from-china-vs-uk-suppliers.html', 'consolidate-shipments-from-china-to-uk.html'];
for (const file of [...shippingGuides, ...newGuides]) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const title = html.match(/<title>(.*?)<\/title>/)[1];
  const description = html.match(/<meta content="([^"]+)" name="description"/)[1];
  assert(title.length >= 50 && title.length <= 60, file + ': title length');
  assert(description.length >= 140 && description.length <= 155, file + ': description length');
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const article = schemas.find(s => s['@type'] === 'Article');
  const expectedDate = newGuides.includes(file) ? '2026-11-21' : '2026-11-10';
  assert.equal(article.datePublished, expectedDate);
  assert.equal(article.dateModified, expectedDate);
  const faq = schemas.find(s => s['@type'] === 'FAQPage');
  const visible = html.match(/<section aria-label="Frequently asked questions">([\s\S]*?)<\/section>/)[1];
  const decode = text => text.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  assert(faq.mainEntity.length >= 3 && faq.mainEntity.length <= 5);
  assert.deepEqual([...visible.matchAll(/<h3>(.*?)<\/h3><p>(.*?)<\/p>/g)].map(m => [decode(m[1]), decode(m[2])]), faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), file + ': visible FAQ matches schema');
  assert(html.includes('Checked November 2026. Rules change; confirm with your customs broker before shipping.'));
  const mainCta = file === 'kitchen-cabinets-from-china-vs-uk-suppliers.html'
    ? 'href="/kitchen-cabinets-sourcing-china.html">Explore kitchen sourcing</a>'
    : 'href="/shipping-from-china-to-uk.html#shipping-quote">Get a shipping quote</a>';
  assert(html.includes(mainCta));
}
// New practical guides have their own publication date and service CTA.
const practicalGuides = [
  ['furniture-pre-shipment-inspection-checklist.html', 'china-sourcing-inspection-and-visits.html'],
  ['how-to-calculate-cbm-furniture-shipping.html', 'shipping-from-china-to-uk.html']
];
for (const [file, cta] of practicalGuides) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  assert(html.match(/<title>(.*?)<\/title>/)[1].length <= 60, file + ': title length');
  const description = html.match(/<meta content="([^"]+)" name="description"/)[1];
  assert(description.length >= 120 && description.length <= 160, file + ': description length');
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const article = schemas.find(s => s['@type'] === 'Article');
  assert.equal(article.datePublished, '2026-11-21');
  assert.equal(article.dateModified, '2026-11-21');
  assert(schemas.some(s => s['@type'] === 'BreadcrumbList'));
  const faq = schemas.find(s => s['@type'] === 'FAQPage');
  const visible = html.match(/<section aria-label="Frequently asked questions">([\s\S]*?)<\/section>/)[1];
  assert.deepEqual([...visible.matchAll(/<h3>(.*?)<\/h3><p>(.*?)<\/p>/g)].map(m => [m[1], m[2]]), faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), file + ': visible FAQ matches schema');
  assert(html.includes('class="btn btn-primary" href="/' + cta + '"'));
}
const insuranceApplianceGuides = ['furniture-shipping-insurance-china-to-uk.html', 'chinese-kitchen-cabinets-uk-appliance-sizes.html'];
for (const file of insuranceApplianceGuides) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const title = html.match(/<title>(.*?)<\/title>/)[1];
  const description = html.match(/<meta content="([^"]+)" name="description"/)[1];
  assert(title.length > 0 && title.length <= 60, file + ': title length');
  assert(description.length >= 120 && description.length <= 160, file + ': description length');
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const article = schemas.find(s => s['@type'] === 'Article');
  assert.equal(article.datePublished, '2026-11-21');
  assert.equal(article.dateModified, '2026-11-21');
  assert.equal(article.mainEntityOfPage, 'https://ikeng.co.uk/' + file);
  assert(schemas.some(s => s['@type'] === 'BreadcrumbList'));
  const faq = schemas.find(s => s['@type'] === 'FAQPage');
  const visible = html.match(/<section aria-label="Frequently asked questions">([\s\S]*?)<\/section>/)[1];
  const decode = text => text.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
  assert(faq.mainEntity.length >= 3 && faq.mainEntity.length <= 5);
  assert.deepEqual([...visible.matchAll(/<h3>(.*?)<\/h3><p>(.*?)<\/p>/g)].map(m => [decode(m[1]), decode(m[2])]), faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), file + ': visible FAQ matches schema');
}
// Specification guides use their own publication dates and service CTAs.
const specificationGuides = ['import-bathroom-fittings-from-china-uk-checklist.html', 'student-accommodation-furniture-specification-checklist.html'];
for (const file of specificationGuides) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  assert(html.match(/<title>(.*?)<\/title>/)[1].length <= 60, file + ': title length');
  const description = html.match(/<meta content="([^"]+)" name="description"/)[1];
  assert(description.length >= 120 && description.length <= 160, file + ': description length');
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  for (const type of ['Article', 'FAQPage', 'BreadcrumbList']) assert(schemas.some(s => s['@type'] === type), file + ': ' + type);
  const faq = schemas.find(s => s['@type'] === 'FAQPage');
  const visible = html.match(/<section aria-label="Frequently asked questions">([\s\S]*?)<\/section>/)[1];
  assert.deepEqual([...visible.matchAll(/<h3>(.*?)<\/h3><p>(.*?)<\/p>/g)].map(m => [m[1], m[2]]), faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), file + ': visible FAQ matches schema');
}
// holidayGuides checks.
const holidayGuides = ['chinese-new-year-furniture-production-delays.html'];
for (const file of holidayGuides) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  assert(html.match(/<title>(.*?)<\/title>/)[1].length <= 60, file + ': title length');
  const description = html.match(/<meta content="([^"]+)" name="description"/)[1];
  assert(description.length >= 120 && description.length <= 160, file + ': description length');
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  for (const type of ['Article', 'FAQPage', 'BreadcrumbList']) assert(schemas.some(s => s['@type'] === type), file + ': ' + type);
  const faq = schemas.find(s => s['@type'] === 'FAQPage');
  const visible = html.match(/<section aria-label="Frequently asked questions">([\s\S]*?)<\/section>/)[1];
  assert.deepEqual([...visible.matchAll(/<h3>(.*?)<\/h3><p>(.*?)<\/p>/g)].map(m => [m[1], m[2]]), faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), file + ': visible FAQ matches schema');
}
// Free tools are indexable landing pages; the blank download remains under /downloads/.
const freeTools = ['cbm-calculator.html', 'furniture-inspection-checklist-template.html', 'room-schedule-template.html'];
for (const file of freeTools) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  assert(schemas.some(s => s['@type'] === 'BreadcrumbList'), file + ': breadcrumbs');
  assert(schemas.some(s => ['WebApplication', 'HowTo'].includes(s['@type'])), file + ': tool schema');
  assert(html.includes('class="related-guides"'), file + ': related guides');
  for (const discovery of ['guides.html', 'sitemap.xml', 'llms.txt']) assert(fs.readFileSync(path.join(root, discovery), 'utf8').includes(file), file + ': ' + discovery);
  const redirects = fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8');
  assert(redirects.includes('from = "/' + file.replace('.html', '') + '"\n  to = "/' + file + '"\n  status = 301\n  force = true'), file + ': explicit redirect');
}
const { calculateCartons, csvCell } = require('../ik-v4/free-tools.js');
const cm = calculateCartons([{ unit: 'cm', values: [120, 60, 20, 10, 18] }]);
const mm = calculateCartons([{ unit: 'mm', values: [1200, 600, 200, 10, 18] }]);
assert.deepEqual(cm, mm, 'cm/mm conversions agree');
assert(Math.abs(cm.cbm - 1.44) < 1e-12);
assert.equal(cm.weight, 180); assert.equal(cm.air, 240); assert.equal(cm.airComparison, 240);
const dense = calculateCartons([{ unit: 'cm', values: [100, 100, 100, 1, 2000] }]);
assert.equal(dense.sea, 2); assert.equal(dense.airComparison, 2000);
const mixed = calculateCartons([{ unit: 'cm', values: [100, 100, 100, 2, 10] }, { unit: 'mm', values: [1000, 500, 500, 4, 5] }]);
assert.equal(mixed.cbm, 3); assert.equal(mixed.weight, 40);
for (const values of [[0, 1, 1, 1, 1], [1, 1, 1, 1.5, 1], [1, 1, 1, 1, -1], [NaN, 1, 1, 1, 1]]) assert.throws(() => calculateCartons([{unit: 'cm', values}]));
assert.equal(csvCell('Room, "A"'), '\"Room, \"\"A\"\"\"');
assert(csvCell('=1+1').startsWith('"\''));
assert(csvCell('  @SUM(A1)').startsWith('"\''));
assert.equal(csvCell('line 1\nline 2'), '"line 1\nline 2"');
assert(!/fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage/.test(fs.readFileSync(path.join(root, 'free-tools.js'), 'utf8')), 'Tool data stays local');
// Lock the pergola landing page intent and canonical URL.
const pergolaHtml = fs.readFileSync(path.join(root, 'pergola-sourcing-china.html'), 'utf8');
assert.equal(pergolaHtml.match(/<h1>(.*?)<\/h1>/)[1], 'Aluminium Pergolas from China, Made to Your Sizes');
assert.equal(pergolaHtml.match(/<link href="([^"]+)" rel="canonical"/)[1], 'https://ikeng.co.uk/pergola-sourcing-china.html');
// Lock the garden room landing page intent and canonical URL.
const gardenRoomHtml = fs.readFileSync(path.join(root, 'garden-room-sourcing-china.html'), 'utf8');
assert.equal(gardenRoomHtml.match(/<h1>(.*?)<\/h1>/)[1], 'Garden Rooms Made to Your Size, Sourced from China');
assert.equal(gardenRoomHtml.match(/<link href="([^"]+)" rel="canonical"/)[1], 'https://ikeng.co.uk/garden-room-sourcing-china.html');
for (const file of ['garden-room-sourcing-china.html', 'buying-a-garden-room-from-china-what-to-check.html']) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const faq = schemas.find(s => s['@type'] === 'FAQPage');
  const visible = html.match(/<section (?:aria-labelledby="faq"|aria-label="Frequently asked questions")>([\s\S]*?)<\/section>/)[1];
  const decode = text => text.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
  assert.deepEqual([...visible.matchAll(/<h3>(.*?)<\/h3><p>(.*?)<\/p>/g)].map(m => [decode(m[1]), decode(m[2])]), faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), file + ': FAQ matches schema');
  assert(schemas.some(s => s['@type'] === 'BreadcrumbList'));
  if (file.startsWith('buying-')) assert.equal(schemas.find(s => s['@type'] === 'Article').datePublished, '2026-11-23');
}
const intentionalChanges = {
  'kitchen-cabinets-sourcing-china.html': ['title'],
  'bathroom-sourcing-china.html': ['title'],
  'sauna-sourcing-china.html': ['title'],
  'collection.html': ['title', 'h1'],
  'collection-kitchens.html': ['title', 'h1'],
  'collection-wardrobes.html': ['title', 'h1'],
  'collection-furniture.html': ['title', 'h1'],

  'china-sourcing-inspection-and-visits.html': ['title', 'h1'],
  'serviced-apartments.html': ['title'],
  'property-developers.html': ['title', 'h1'],
  'ffe-sourcing.html': ['title', 'h1'],
  'furniture-sourcing-china.html': ['title', 'h1'],
  'furniture-for-multiple-properties.html': ['title', 'h1'],
  'whole-house-furniture-package.html': ['title', 'h1'],
  'interior-design-studios.html': ['title', 'h1'],
  'hmo-landlords.html': ['title'],
  'shipping-times-china-to-uk.html': ['title'],

  'design-and-specification.html': ['title', 'h1'],
  'kitchen-cabinets-from-china-what-to-check.html': ['title'],
  'furnish-serviced-apartment-from-china.html': ['title']
};
// Lock the distinct furniture service intents, metadata lengths and cross-links.
const furnitureIntents = [
  [
    "ffe-sourcing.html",
    "FF&E Procurement from China for UK Hospitality | IK ENG",
    "FF&E Procurement from China for Hospitality and Projects",
    "Source furniture, fixtures and equipment for hospitality and project fit-outs. Coordinate schedules, samples, inspections and UK site delivery with IK ENG."
  ],
  [
    "furniture-sourcing-china.html",
    "Furniture Sourcing from China to the UK | IK ENG",
    "Furniture Sourcing from China to the UK",
    "Source furniture for UK property projects with specification, factory checks and delivery planning. Send your furniture schedule for suitable options."
  ],
  [
    "property-developers.html",
    "Furniture Packs for Property Developers | IK ENG",
    "Furniture packs for property developers",
    "Source furniture packs, kitchens and fitted interiors for UK developments. Send unit counts, room schedules and delivery dates for a defined project quotation."
  ],
  [
    "furniture-for-multiple-properties.html",
    "BTR Furniture Packs & Portfolio Rollouts UK | IK ENG",
    "BTR Furniture Packs and Portfolio Rollouts",
    "Coordinate Build to Rent furniture packs and portfolio rollouts with IK ENG. Use a master specification, property schedules and agreed delivery stages."
  ],
  [
    "whole-house-furniture-package.html",
    "Whole House Furniture Packages from China for UK | IK ENG",
    "Whole House Furniture Packages for Individual Properties",
    "Plan kitchens, wardrobes, bathrooms and furniture for your UK home. Send plans and a room schedule for a scoped sourcing and delivery quotation."
  ],
  [
    "interior-design-studios.html",
    "Furniture Sourcing for Interior Designers | IK ENG",
    "Furniture Sourcing for Interior Designers",
    "Furniture sourcing for interior designers: retain specification control while IK ENG coordinates suppliers, samples, approvals, inspections and repeat orders."
  ]
];
for (const [file, title, h1, description] of furnitureIntents) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const encode = text => text.replace(/&/g, '&amp;');
  assert.equal(html.match(/<title>(.*?)<\/title>/)[1], encode(title), file + ': intent title');
  assert.equal(html.match(/<h1>(.*?)<\/h1>/)[1], encode(h1), file + ': intent H1');
  assert.equal(html.match(/<meta content="([^"]+)" name="description"/)[1], encode(description));
  assert(title.length <= 60 && description.length >= 120 && description.length <= 160, file + ': metadata lengths');
  const chooser = html.match(/<section aria-labelledby="which-service">([\s\S]*?)<\/section>/)[1];
  for (const [other] of furnitureIntents) if (other !== file) assert(chooser.includes('href="/' + other + '"'), file + ': cross-link to ' + other);
}
assert.equal(fs.readFileSync(path.join(root, 'china-sourcing-inspection-and-visits.html'), 'utf8').match(/<h1>(.*?)<\/h1>/)[1], 'Factory and Pre-shipment Inspections in China for UK Buyers');
for (const file of htmlFiles) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  assert(!html.includes('\0'), file + ': no NULL bytes');
  for (const block of html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) JSON.parse(block[1]);
  const trackedOnMain = execFileSync('git', ['ls-tree', '--name-only', 'origin/main', '--', 'ik-v4/' + file], { cwd: path.join(root, '..'), encoding: 'utf8' }).trim();
  const before = trackedOnMain ? execFileSync('git', ['show', 'origin/main:ik-v4/' + file], { cwd: path.join(root, '..'), encoding: 'utf8' }) : null;
  if (!before) {
    assert.equal((html.match(/<h1\b[^>]*>/gi) || []).length, 1, file + ': one H1 on new page');
    assert.equal((html.match(/rel="canonical"/g) || []).length, 1, file + ': one canonical on new page');
    assert(html.includes('https://ikeng.co.uk/' + file), file + ': canonical URL for new page');
  }
  if (before) for (const [field, pattern] of [
    ['title', /<title>[\s\S]*?<\/title>/gi],
    ['h1', /<h1\b[^>]*>[\s\S]*?<\/h1>/gi],
    ['canonical', /<link\b[^>]*rel="canonical"[^>]*>/gi]
  ]) {
    if (field !== 'canonical' && (intentionalChanges[file] || []).includes(field)) continue;
    assert.deepEqual(html.match(pattern), before.match(pattern), file + ': ' + field + ' unchanged');
  }
  // The static projects page has no lead form or tracked contact CTA.
  if (file !== 'projects.html') {
  assert.equal((html.match(/src="\/lead-source.js"/g) || []).length, 1);
  const clickScript = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('whatsapp_click'));
  assert(clickScript, file);
  assert.equal((html.match(/event: 'whatsapp_click'/g) || []).length, 1);
  for (const consent of [true, false]) {
    let click; const events = []; const context = { window: { _ikGtmLoaded: consent, dataLayer: events }, dataLayer: events, location: { href: 'https://example.test/' }, document: { addEventListener: (_, fn) => { click = fn; } } };
    vm.runInNewContext(clickScript, context);
    for (const href of ['https://wa.me/447767990007', 'https://example.test/#brief', 'tel:+447767990007']) click({ target: { closest: () => ({ href }) } });
    assert.deepEqual(events.map(e => e.event), consent ? ['whatsapp_click', 'brief_cta_click', 'phone_click'] : []);
  }
  }
  for (const match of html.matchAll(/<form\b[^>]*name="(sourcing-brief|package-brief|trade-catalogue|guide-download|shipping-quote)"[^>]*>([\s\S]*?)<\/form>/g)) assert.equal((match[2].match(/name="lead_source"/g) || []).length, 1, file);
  for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const url = new URL(match[1].replace(/&amp;/g, '&'), 'https://ikeng.co.uk/' + file);
    if (url.origin !== 'https://ikeng.co.uk') continue;
    let target = decodeURIComponent(url.pathname).replace(/^\//, '') || 'index.html';
    if (!path.extname(target)) target += '.html';
    if (!fs.existsSync(path.join(root, target))) { broken.push(file + ': ' + match[1]); continue; }
    if (url.hash && target.endsWith('.html') && !fs.readFileSync(path.join(root, target), 'utf8').includes('id="' + decodeURIComponent(url.hash.slice(1)) + '"')) broken.push(file + ': ' + match[1]);
  }
}
assert.deepEqual(broken, []);
async function catalogue(consent) {
  let submit, captureOk = false, deliveryOk = false; const requests = [], events = [];
  const fields = { name: { value: 'Test' }, email: { value: 'test@example.com' }, 'bot-field': { value: '' }, lead_source: { value: expected } };
  const status = { dataset: {} }, button = {};
  const form = { elements: fields, querySelector: selector => selector === '.catalogue-status' ? status : button, reportValidity: () => true, addEventListener: (_, fn) => { submit = fn; } };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'catalogue-form.js'), 'utf8'), {
    document: { querySelectorAll: () => [form] }, window: { _ikGtmLoaded: consent, dataLayer: events }, URLSearchParams, AbortSignal,
    crypto: { randomUUID: () => 'test-request' }, FormData: class extends Map { constructor() { super(Object.entries(fields).map(([k, v]) => [k, v.value])); } },
    fetch: async (url, options) => { requests.push({ url, options }); return { ok: url === '/' ? captureOk : deliveryOk, json: async () => ({ sent: deliveryOk }) }; }
  });
  const send = () => submit({ preventDefault() {} });
  await send(); assert.equal(events.length, 0);
  captureOk = true; await send(); assert.equal(events.length, consent ? 1 : 0);
  fields.lead_source.value = 'direct/organic'; deliveryOk = true; await send(); await send();
  assert.equal(requests.filter(r => r.url === '/').length, 2, 'Only failed capture is retried');
  assert.equal(events.length, consent ? 1 : 0, 'Email retry and duplicate cannot count again');
  if (consent) assert.equal(events[0].form_name, 'trade_catalogue');
  assert.equal(new URLSearchParams(requests[1].options.body).get('lead_source'), expected);
}
async function briefCapture(name, consent) {
  let submit, valid = false, captureOk = false, role = false;
  const events = [], requests = [], shown = [], button = {}, error = { style: {}, setAttribute() {} };
  const shipping = name === 'shipping-quote';
  const fields = { 'form-name': name, name: 'Test', email: 'test@example.com', lead_source: expected, 'bot-field': '' };
  const form = { getAttribute: () => name, append() {}, reportValidity: () => valid,
    querySelector: selector => selector === 'input[name=role]:checked' ? role : button,
    addEventListener: (_, fn) => { submit = fn; } };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'brief-form.js'), 'utf8'), {
    document: { querySelectorAll: () => [], createElement: () => error, getElementById: id => {
      if (id === (shipping ? 'shippingQuoteForm' : 'briefForm')) return form;
      if (id === (shipping ? 'shippingSuccess' : 'briefSuccess')) return { classList: { add: value => shown.push(value) } };
      return null;
    } }, location: { search: '' }, window: { _ikGtmLoaded: consent, dataLayer: events }, URLSearchParams, AbortSignal,
    FormData: class extends Map { constructor() { super(Object.entries(fields)); } },
    fetch: async (url, options) => { requests.push({ url, options }); return { ok: captureOk }; }
  });
  const send = () => submit({ preventDefault() {} });
  await send(); assert.equal(requests.length, 0, 'Invalid form cannot submit');
  valid = true;
  if (!shipping) { await send(); assert.equal(requests.length, 0, 'Sourcing still requires role'); role = true; }
  await send(); assert.equal(events.length, 0, 'Failed capture cannot count');
  assert.equal(error.hidden, false); assert.equal(button.disabled, false);
  captureOk = true; await send(); await send();
  assert.equal(requests.length, 2, 'Failure can retry; successful capture cannot duplicate');
  assert.deepEqual(shown, ['show']);
  assert.equal(events.length, consent ? 1 : 0);
  if (consent) { assert.equal(events[0].event, 'generate_lead'); assert.equal(events[0].form_name, shipping ? 'shipping_quote' : 'sourcing_brief'); }
  const payload = new URLSearchParams(requests[1].options.body);
  assert.equal(payload.get('form-name'), name); assert.equal(payload.get('lead_source'), expected);
}
const shippingHtml = fs.readFileSync(path.join(root, 'shipping-from-china-to-uk.html'), 'utf8');
for (const field of ['name', 'email', 'phone', 'supplier_name', 'supplier_city', 'goods_description', 'cartons_weight_volume', 'ready_date', 'uk_postcode', 'shipping_method', 'ddp_quote', 'cargo_insurance', 'pre_shipment_inspection', 'notes', 'lead_source', 'bot-field']) assert(shippingHtml.includes('name="' + field + '"'), 'Shipping field: ' + field);
assert(/<form\b[^>]*name="shipping-quote"[^>]*data-netlify="true"[^>]*data-netlify-honeypot="bot-field"/.test(shippingHtml));
const shippingFaq = [...shippingHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1])).find(s => s['@type'] === 'FAQPage');
const visibleFaq = shippingHtml.match(/<section aria-labelledby="faq">([\s\S]*?)<\/section>/)[1];
const plain = text => text.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
assert.deepEqual([...visibleFaq.matchAll(/<h3>(.*?)<\/h3><p>([\s\S]*?)<\/p>/g)].map(m => [plain(m[1]), plain(m[2])]), shippingFaq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), 'Visible shipping FAQ exactly matches schema');
(async () => {
  await catalogue(true); await catalogue(false);
  for (const name of ['sourcing-brief', 'shipping-quote']) for (const consent of [true, false]) await briefCapture(name, consent);
  console.log('PASS: consent, attribution, form validation/retries/duplicate guards, shipping and sourcing generate_lead, catalogue retries, shipping FAQ/schema, JSON-LD, local links and unchanged titles/H1/canonicals on ' + htmlFiles.length + ' pages.');
})().catch(error => { console.error(error); process.exitCode = 1; });
