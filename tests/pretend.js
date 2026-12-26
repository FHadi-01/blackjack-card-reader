'use strict';
// A second browser tab plays the part of the iPad, and is captured with real screen sharing.
const fs = require('fs');
const path = require('path');
const SCREENS = path.join(__dirname, 'screens');

exports.SCREENS = SCREENS;
exports.picture = (n) => `data:image/png;base64,${fs.readFileSync(path.join(SCREENS, `${n}.png`)).toString('base64')}`;
exports.open = (chromium) => chromium.launch({ channel: process.env.CI ? 'chromium' : 'msedge', args: ['--auto-select-tab-capture-source-by-title=Pretend iPad'] });

// On a busy computer the browser's automatic picker can miss the other tab. The page must say so, and trying again must work.
exports.choose = async (expect, page, ipad) => {
  const status = page.locator('#status');
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: 'Choose the iPad window' }).click();
    // A real window always moves; this tab must be nudged or it may never send its first picture.
    await expect(async () => {
      await ipad.evaluate(() => { document.body.style.background = document.body.style.background === 'rgb(17, 17, 17)' ? '#121212' : '#111111'; });
      expect(await status.textContent()).toMatch(/^(I can see the table|No picture was chosen)/);
    }).toPass({ timeout: 15000 });
    if (/^I can see/.test(await status.textContent())) break;
    console.log('picker missed the tab, trying again');
  }
  await expect(status).toHaveText('I can see the table. Waiting for a hand.');
};
