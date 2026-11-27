// Renders tiktok.html to PNG frames at 30fps. Usage: node frames.cjs <outdir> [seconds] [onlyTimes...]
const { chromium } = require('/Users/joncolon/Repos/TDA/node_modules/playwright-core');
const path = require('path'); const fs = require('fs');
(async () => {
  const out = process.argv[2]; const dur = +(process.argv[3] || 16); const only = process.argv.slice(4).map(Number);
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  await p.goto('file://' + path.join(__dirname, 'tiktok.html'), { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  const times = only.length ? only : Array.from({ length: Math.round(dur * 30) }, (_, i) => i / 30);
  for (let i = 0; i < times.length; i++) {
    await p.evaluate(t => render(t), times[i]);
    await p.screenshot({ path: path.join(out, `f${String(i).padStart(4, '0')}.png`) });
  }
  await b.close();
})();
