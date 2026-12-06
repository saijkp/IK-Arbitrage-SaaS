const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '../ik-v4');
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });
}
let footers = 0, pricePages = 0;
for (const file of walk(root).filter(file => /\.(html|txt|md|js|json)$/i.test(file))) {
  const source = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(source, /not\s+VAT\s+registered|no\s+VAT\s+is\s+added/i, file);
  if (!file.endsWith('.html')) continue;
  if (source.includes('17044943')) {
    const footer = source.match(/<footer\b[^>]*>[\s\S]*?<\/footer>/i)?.[0];
    assert.ok(footer, `${file}: company details need a footer`);
    assert.match(footer, /Company no\. 17044943(?: ·| &middot;) VAT no\. 532 6024 22/, file);
    footers++;
  }
  if (source.includes('Delivered prices include VAT, import duty and delivery.')) {
    assert.doesNotMatch(source, /includes? import VAT and duty/i, file);
    pricePages++;
  }
  for (const match of source.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    const data = JSON.parse(match[1]);
    if (data['@id'] === 'https://ikeng.co.uk/#organization') {
      assert.equal(data.vatID, 'GB532602422');
    }
  }
}
assert.equal(footers, 2);
assert.equal(pricePages, 8);
assert.match(fs.readFileSync(path.join(root, 'llms.txt'), 'utf8'), /Sauna delivered prices include VAT, import duty and delivery\./);
console.log(`PASS: VAT wording, JSON-LD, ${pricePages} consumer price pages and ${footers} company footers.`);
