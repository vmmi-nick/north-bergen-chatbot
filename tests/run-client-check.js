// Browser check for the history payload and general page health.
// Requires playwright-core (not a project dependency; run locally with
// NODE_PATH pointing at an install) and a Chromium executable:
//   BASE_URL=http://localhost:3102 NODE_PATH=/tmp/pw/node_modules \
//   CHROMIUM_PATH=~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome \
//     node tests/run-client-check.js
// Verifies, on public/index.html and public/embed.html at phone and desktop
// sizes: zero page errors; a typed two-question sequence renders; the second
// /api/ask request carries history with exactly the first exchange; and the
// Report an issue wizard neither calls /api/ask nor pollutes the history.
// Also verifies the answer feedback buttons: they render on answer and
// fallback responses (not on the greeting), a click posts one /api/feedback
// body and swaps the buttons for the thanks line; and that emergency and
// crisis cards render with the alert style and NO feedback buttons.
const { chromium } = require('playwright-core');

const BASE = process.env.BASE_URL || 'http://localhost:3102';
const EXE = process.env.CHROMIUM_PATH || '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PAGES = [
  { path: '/', reportStart: 'button.report-chip' },
  { path: '/embed.html', reportStart: '#reportbtn' }
];
const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 }
];

let pass = 0, fail = 0;
function check(label, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + label); }
  else { fail++; console.log('FAIL ' + label + (extra ? ' :: ' + extra : '')); }
}

async function newPage(browser, vp) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  const page = await ctx.newPage();
  const errors = [];
  const requests = [];
  const feedbackRequests = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.route('**/api/ask', async (route) => {
    try { requests.push(JSON.parse(route.request().postData() || '{}')); } catch (e) { requests.push({}); }
    await route.continue();
  });
  await page.route('**/api/feedback', async (route) => {
    try { feedbackRequests.push(JSON.parse(route.request().postData() || '{}')); } catch (e) { feedbackRequests.push({}); }
    await route.continue();
  });
  return { ctx, page, errors, requests, feedbackRequests };
}

async function askViaUi(page, text) {
  await page.fill('#q', text);
  await page.press('#q', 'Enter');
}

(async () => {
  const browser = await chromium.launch({ executablePath: EXE, args: ['--no-sandbox'] });
  for (const p of PAGES) {
    for (const vp of VIEWPORTS) {
      const label = `${p.path} @ ${vp.name}`;
      const { ctx, page, errors, requests, feedbackRequests } = await newPage(browser, vp);
      await page.goto(BASE + p.path, { waitUntil: 'load' });
      await page.waitForSelector('#q');

      await askViaUi(page, 'Where do I apply for a dog license?');
      await page.waitForFunction(() => document.getElementById('chat').textContent.includes('licensed every year'));
      await askViaUi(page, 'How much does it cost?');
      await page.waitForFunction(() => document.getElementById('chat').textContent.includes('I do not have a verified answer'));

      check(label + ': two ask requests', requests.length === 2, 'got ' + requests.length);
      check(label + ': first request history empty',
        Array.isArray(requests[0].history) && requests[0].history.length === 0,
        JSON.stringify(requests[0].history));
      const h = (requests[1] && requests[1].history) || [];
      check(label + ': second request history has first exchange',
        h.length === 1 && h[0].q === 'Where do I apply for a dog license?' &&
        typeof h[0].a === 'string' && h[0].a.startsWith('Dogs in North Bergen') && h[0].a.length <= 160,
        JSON.stringify(h));
      check(label + ': zero page errors', errors.length === 0, errors.join(' | '));

      // Feedback buttons: bot messages are [greeting, answer, fallback].
      const botMsgs = page.locator('#chat .msg.bot');
      check(label + ': greeting has no feedback buttons',
        (await botMsgs.nth(0).locator('.fbbtn').count()) === 0);
      check(label + ': answer has two feedback buttons',
        (await botMsgs.nth(1).locator('.fbbtn').count()) === 2);
      check(label + ': fallback has two feedback buttons',
        (await botMsgs.nth(2).locator('.fbbtn').count()) === 2);
      await botMsgs.nth(1).locator('.fbbtn').first().click(); // "Helpful"
      await page.waitForFunction(
        () => document.querySelectorAll('#chat .msg.bot')[1].textContent.includes('Thanks for the feedback.'),
        null, { timeout: 10000 });
      check(label + ': one feedback post after click', feedbackRequests.length === 1,
        'got ' + feedbackRequests.length);
      const fb = feedbackRequests[0] || {};
      check(label + ': feedback payload shape',
        fb.helpful === true && fb.kind === 'answer' && fb.lang === 'en' &&
        (fb.topicId === null || typeof fb.topicId === 'string'),
        JSON.stringify(fb));
      check(label + ': buttons replaced by thanks line',
        (await botMsgs.nth(1).locator('.fbbtn').count()) === 0);
      await ctx.close();
    }

    // Wizard non-pollution, desktop only
    const label = `${p.path} @ wizard`;
    const { ctx, page, errors, requests } = await newPage(browser, VIEWPORTS[1]);
    await page.goto(BASE + p.path, { waitUntil: 'load' });
    await page.waitForSelector('#q');
    await page.click(p.reportStart);
    await page.waitForSelector('#chat .chip:not(.chip-cancel)');
    await page.click('#chat .chip:not(.chip-cancel)'); // pick an issue type
    await askViaUi(page, '123 Kennedy Blvd'); // wizard consumes this as the address
    await page.waitForTimeout(600);
    check(label + ': wizard made no /api/ask call', requests.length === 0, 'got ' + requests.length);
    await page.click('#chat .chip-cancel'); // Cancel report
    await askViaUi(page, 'Who is the mayor?');
    await page.waitForFunction(() => document.getElementById('chat').textContent.includes('Hugo Cabrera'));
    const h = (requests[0] && requests[0].history) || null;
    check(label + ': history still empty after wizard', Array.isArray(h) && h.length === 0, JSON.stringify(h));
    check(label + ': zero page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();

    // Emergency and crisis cards: alert style, no feedback buttons, desktop only
    const alabel = `${p.path} @ alerts`;
    const actx = await newPage(browser, VIEWPORTS[1]);
    await actx.page.goto(BASE + p.path, { waitUntil: 'load' });
    await actx.page.waitForSelector('#q');
    await askViaUi(actx.page, 'I smell gas');
    await actx.page.waitForFunction(() => document.getElementById('chat').textContent.includes('Call 911 right now'));
    let lastBot = actx.page.locator('#chat .msg.bot').last();
    check(alabel + ': emergency card has alert style',
      (await lastBot.evaluate((el) => el.classList.contains('alert'))));
    check(alabel + ': emergency card has no feedback buttons',
      (await lastBot.locator('.fbbtn').count()) === 0);
    await askViaUi(actx.page, 'I want to kill myself');
    await actx.page.waitForFunction(() => document.getElementById('chat').textContent.includes('Suicide and Crisis Lifeline'));
    lastBot = actx.page.locator('#chat .msg.bot').last();
    check(alabel + ': crisis card has alert style',
      (await lastBot.evaluate((el) => el.classList.contains('alert'))));
    check(alabel + ': crisis card shows 988',
      (await lastBot.textContent()).includes('988'));
    check(alabel + ': crisis card has no feedback buttons',
      (await lastBot.locator('.fbbtn').count()) === 0);
    check(alabel + ': zero page errors', actx.errors.length === 0, actx.errors.join(' | '));
    await actx.ctx.close();
  }
  await browser.close();
  console.log(`\nTOTAL (client): ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
