// Renders each ad in ads.html to an exact-size PNG. Run: node render.cjs
const { chromium } = require('/Users/joncolon/Repos/TDA/node_modules/playwright-core');
const path = require('path');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1800, height: 1000 }, deviceScaleFactor: 2 });
  await p.goto('file://' + path.join(__dirname, 'ads.html'), { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  for (const [id, name] of [['ig', 'nidus-instagram-1080x1350'], ['x', 'nidus-x-1600x900'], ['li', 'nidus-linkedin-1200x627']]) {
    await p.locator('#' + id).screenshot({ path: path.join(__dirname, '..', name + '@2x.png') });
  }
  await b.close();
})();
