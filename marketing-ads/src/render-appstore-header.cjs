// Renders iOS App Store promotional headers from appstore-header.html to exact-size PNGs.
// Run: node render-appstore-header.cjs
const { chromium } = require('/Users/joncolon/Repos/TDA/node_modules/playwright-core');
const path = require('path');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 4400, height: 1200 },
    deviceScaleFactor: 1,
  });
  await page.goto('file://' + path.join(__dirname, 'appstore-header.html'), {
    waitUntil: 'load',
  });
  await page.evaluate(() => document.fonts.ready);

  const targets = [
    ['appstore-16x9', 'nidus-appstore-header-1920x1080.png'],
    ['appstore-wide', 'nidus-appstore-header-4320x1080.png'],
  ];

  for (const [id, filename] of targets) {
    const outPath = path.join(__dirname, '..', filename);
    await page.locator('#' + id).screenshot({ path: outPath });
    console.log('Wrote', outPath);
  }

  await browser.close();
})();
