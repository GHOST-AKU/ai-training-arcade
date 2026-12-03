// Real-browser DOM/layout checks only. No screenshots or pixel inspection.
async (page) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const results = [];
  for (const id of ['index', 'gbm', 'svm', 'kmeans', 'tree', 'linear', 'logistic', 'nn', 'forest']) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`http://127.0.0.1:4173/${id}.html`);
    await page.waitForFunction(() => window.ArcadeCamera && window.LabI18n);
    await page.evaluate(() => document.fonts.ready);
    if (await page.locator('.theme-toggle').count() !== 1 || await page.locator('.language-toggle').count() !== 1) throw new Error(`${id}: duplicate or missing preferences`);
    if (await page.locator('.lab-select option').count() !== (id === 'index' ? 0 : 13)) throw new Error(`${id}: navigation`);
    await page.evaluate(() => window.LabI18n.setLanguage('en'));
    if (id !== 'index') {
      const before = await page.locator('#roundValue').textContent();
      await page.locator(id === 'tree' ? '#bestBtn' : '#stepBtn').click();
      await page.locator('#expandLogBtn').click();
      if (await page.locator('#logOverlay').isHidden()) throw new Error(`${id}: log failed to open`);
      await page.keyboard.press('Escape');
      await page.locator('#undoBtn').click();
      if (await page.locator('#roundValue').textContent() !== before) throw new Error(`${id}: undo`);
    }
    for (const [width, height] of [[1440,900], [844,390], [390,844]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const layout = await page.evaluate(() => ({
        width: innerWidth,
        overflow: document.documentElement.scrollWidth > innerWidth + 1 || document.documentElement.scrollHeight > innerHeight + 1,
        hidden: getComputedStyle(document.querySelector('main')).visibility === 'hidden',
        summariesValid: [...document.querySelectorAll('details')].every((e) => e.firstElementChild?.tagName === 'SUMMARY'),
        fontLoaded: [...document.fonts].some((font) => font.family === 'Arcade Pixel' && font.status === 'loaded'),
      }));
      if (layout.overflow || layout.hidden || !layout.summariesValid || !layout.fontLoaded) throw new Error(`${id}: ${JSON.stringify(layout)}`);
      results.push({ id, width, height, ...layout });
    }
  }
  await page.goto('http://127.0.0.1:4173/attention.html');
  await page.waitForFunction(() => !!window.ArcadeCamera);
  await page.keyboard.press('Space');
  if (await page.locator('#rewindTurn').isDisabled()) throw new Error('Cabinet action key did not submit');
  await page.keyboard.press('z');
  if (!(await page.locator('#rewindTurn').isDisabled())) throw new Error('Cabinet undo key did not rewind');
  const cameraScale = () => page.locator('.camera-world').evaluate((world) =>
    new DOMMatrix(getComputedStyle(world).transform).a);
  const initial = await cameraScale();
  await page.locator('.camera-dock button').filter({ hasText: /^\+$/ }).click();
  if (await cameraScale() <= initial) throw new Error('Camera zoom did not increase');
  await page.locator('.camera-frame').focus();
  await page.keyboard.press('0');
  if (Math.abs(await cameraScale() - initial) > 0.001) throw new Error('Fit did not restore the framing');
  if (errors.length) throw new Error(errors.join('\n'));
  return results;
};
