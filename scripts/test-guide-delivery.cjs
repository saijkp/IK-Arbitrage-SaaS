const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require('node:path').join(__dirname, '../ik-v4/guide-form.js'), 'utf8');
async function run(outcome) {
  let submit; const requests = [], events = [];
  const success = { textContent: 'Check your inbox', classList: { add() {} }, setAttribute() {} };
  const form = { append() {}, addEventListener(_, fn) { submit = fn; }, querySelector: () => ({}), style: {} };
  const elements = { guideModal: { addEventListener() {} }, guideForm: form, 'g-name': { value: 'Pat' }, 'g-email': { value: 'pat@example.com' }, 'guide-success': success };
  const context = { console: { error() {} }, URLSearchParams, AbortSignal, FormData: class {},
    window: { _ikGtmLoaded: true, dataLayer: events },
    document: { getElementById: id => elements[id], addEventListener() {}, createElement: () => ({ style: {}, setAttribute() {} }) },
    fetch: async url => { requests.push(url); if (url === '/') return { ok: true }; if (outcome === 'network') throw Error(); return { ok: outcome !== 'http', json: async () => outcome === 'invalid' ? {} : { sent: true } }; }
  };
  vm.runInNewContext(source, context); await submit({ preventDefault() {} });
  assert.deepEqual(requests, ['/', '/.netlify/functions/send-guide']);
  assert.equal(form.style.display, 'none');
  assert.equal(events.length, 1, 'Capture conversion recorded even if email fails');
  return success.textContent;
}
(async () => {
  assert.match(await run('ok'), /Check your inbox/);
  for (const result of ['http', 'network', 'invalid']) assert.match(await run(result), /request is recorded.*could not confirm.*do not need to submit/);
  console.log('PASS: guide email success, HTTP failure, network failure and missing delivery confirmation; capture is not repeated.');
})().catch(e => { console.error(e); process.exit(1); });
