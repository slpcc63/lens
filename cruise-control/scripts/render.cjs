// Renders SVGs to PNG with Chrome (for the manifest icons and previews).
const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const [svgPath, outPath, size] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true });
  const p = await b.newPage({ viewport: { width: +size, height: +size } });
  const svg = fs.readFileSync(svgPath, 'utf8');
  await p.setContent(`<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${size}" height="${size}" style="display:block"></body></html>`);
  await p.waitForTimeout(100);
  await p.screenshot({ path: outPath, omitBackground: true });
  await b.close();
})();
