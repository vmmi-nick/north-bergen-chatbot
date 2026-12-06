// Single-turn regression runner (no history sent). Usage:
//   BASE_URL=http://localhost:3101 node tests/run-suite.js
// Classifies each /api/ask response as EMERGENCY / CRISIS / FALLBACK /
// MODEL / MEETINGS / topic:<id> (by matching the lead against data/index.json) and
// compares with tests/scenarios.json. Exit code 1 if any check fails.
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE_URL || 'http://localhost:3101';
const suite = JSON.parse(fs.readFileSync(path.join(__dirname, 'scenarios.json'), 'utf8'));
const index = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'index.json'), 'utf8'));

const leadToTopic = new Map();
for (const t of index.topics) {
  leadToTopic.set(t.en.lead, t.id);
  if (t.es && t.es.lead) leadToTopic.set(t.es.lead, t.id);
}

function classify(data) {
  if (!data || data.error) return 'ERROR:' + (data && data.error);
  if (data.kind === 'crisis') return 'CRISIS';
  if (data.kind === 'emergency') return 'EMERGENCY';
  if (data.kind === 'fallback') return 'FALLBACK';
  if (data.kind === 'model') return 'MODEL';
  if (data.kind === 'answer') {
    if (/Board of Commissioners meeting is|reunión de la Junta de Comisionados es/.test(data.lead || '')) return 'MEETINGS';
    return 'topic:' + (leadToTopic.get(data.lead) || 'UNKNOWN');
  }
  return 'KIND:' + data.kind;
}

async function ask(q, lang) {
  const res = await fetch(BASE + '/api/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: q, lang: lang || 'en' })
  });
  return res.json();
}

function ok(actual, s) {
  const expects = Array.isArray(s.expect) ? s.expect : [s.expect];
  if (!expects.includes(actual)) return false;
  const notExpects = s.notExpect ? (Array.isArray(s.notExpect) ? s.notExpect : [s.notExpect]) : [];
  if (notExpects.includes(actual)) return false;
  return true;
}

(async () => {
  let pass = 0, fail = 0;
  const failures = [];
  const run = async (label, s) => {
    const data = await ask(s.q, s.lang);
    const actual = classify(data);
    let good = ok(actual, s);
    if (s.expectLang && data.lang !== s.expectLang) good = false;
    const tag = good ? 'PASS' : 'FAIL';
    if (good) pass++; else { fail++; failures.push(label); }
    console.log(`${tag} ${label} expect=${JSON.stringify(s.expect)} got=${actual}${s.expectLang ? ' lang=' + data.lang : ''} :: ${s.q}`);
  };
  for (const s of suite.scenarios) await run('#' + s.n, s);
  for (const s of suite.critical) await run(s.id, s);
  console.log(`\nTOTAL: ${pass} pass, ${fail} fail${failures.length ? ' — failing: ' + failures.join(', ') : ''}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
