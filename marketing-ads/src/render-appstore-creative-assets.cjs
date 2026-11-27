// Renders official Apple App Store Connect Creative Assets from appstore-creative-assets.html:
//   - Product Page Header: 3840 x 1646 (21:9, safe area 1646 x 661 at x:1097, y:493)
//   - Universal Asset:     5244 x 2950 (16:9, safe area 1402 x 962 at x:1921, y:660)
// Run: node render-appstore-creative-assets.cjs
const { chromium } = require('/Users/joncolon/Repos/TDA/node_modules/playwright-core');
const path = require('path');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 5300, height: 3100 },
    deviceScaleFactor: 1,
  });
  await page.goto('file://' + path.join(__dirname, 'appstore-creative-assets.html'), {
    waitUntil: 'load',
  });
  await page.evaluate(() => document.fonts.ready);

  const targets = [
    ['header-21x9', 'nidus-appstore-product-page-header-3840x1646.png'],
    ['universal-16x9', 'nidus-appstore-universal-asset-5244x2950.png'],
  ];

  for (const [id, filename] of targets) {
    const outPath = path.join(__dirname, '..', filename);
    await page.locator('#' + id).screenshot({ path: outPath });
    console.log('Wrote', outPath);
  }

  await browser.close();
})();
