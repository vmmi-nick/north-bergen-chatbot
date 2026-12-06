// Direct endpoint checks for POST /api/feedback. Usage:
//   BASE_URL=http://localhost:3101 node tests/run-feedback-check.js
// A valid body returns 200 {ok:true}; every malformed shape returns 400.
const BASE = process.env.BASE_URL || 'http://localhost:3101';

let pass = 0, fail = 0;
function check(label, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + label); }
  else { fail++; console.log('FAIL ' + label + (extra ? ' :: ' + extra : '')); }
}

async function post(body, raw) {
  const res = await fetch(BASE + '/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: raw ? body : JSON.stringify(body)
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* 400s from the JSON parser carry no JSON body */ }
  return { status: res.status, data };
}

(async () => {
  let r = await post({ helpful: true, kind: 'answer', topicId: null, lang: 'en' });
  check('valid body (topicId null) returns ok', r.status === 200 && r.data && r.data.ok === true, `status=${r.status}`);
  r = await post({ helpful: false, kind: 'fallback', topicId: 'dog-license', lang: 'es' });
  check('valid body (topicId string) returns ok', r.status === 200 && r.data && r.data.ok === true, `status=${r.status}`);
  r = await post({ helpful: 'yes', kind: 'answer', topicId: null, lang: 'en' });
  check('non-boolean helpful rejected', r.status === 400, `status=${r.status}`);
  r = await post({ kind: 'answer', topicId: null, lang: 'en' });
  check('missing helpful rejected', r.status === 400, `status=${r.status}`);
  r = await post({ helpful: true, kind: 'answer', lang: 'en' });
  check('missing topicId rejected', r.status === 400, `status=${r.status}`);
  r = await post({ helpful: true, kind: 'answer', topicId: 42, lang: 'en' });
  check('numeric topicId rejected', r.status === 400, `status=${r.status}`);
  r = await post({ helpful: true, kind: 7, topicId: null, lang: 'en' });
  check('numeric kind rejected', r.status === 400, `status=${r.status}`);
  r = await post({ helpful: true, kind: 'answer', topicId: null });
  check('missing lang rejected', r.status === 400, `status=${r.status}`);
  r = await post('{not json', true);
  check('malformed JSON rejected', r.status === 400, `status=${r.status}`);
  console.log(`\nTOTAL (feedback): ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
