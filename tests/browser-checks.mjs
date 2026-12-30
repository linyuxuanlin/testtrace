// Called by the local Playwright entry point with the original page and viewport.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze, originalEvidence } from '../src/core.mjs';

export async function checkWidth(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
}
export async function checkComparison(page, prefix, width) {
  const row = page.locator('.table-row[aria-pressed=true]');
  const evidence = page.locator('#evidence');
  await checkWidth(page);
  assert.equal(await row.count(), 1);
  assert.match(await row.textContent(), /PTR:1000/);
  assert.match(await row.textContent(), /5 \/ 5/);
  assert.match(await evidence.textContent(), /1.25 V/);
  assert.match(await evidence.textContent(), /Byte 98 \(0x62\)/);
  assert.equal(await evidence.locator('mark').textContent(),'00 00 a0 3f');
  await page.screenshot({ path: 'playwright-output/' + prefix + '-evidence-' + width + '.png' });
  for (const [run, file] of [
    ['A', 'baseline'],
    ['B', 'candidate'],
  ]) {
    const bytes = readFileSync(new URL('../public/demo-' + file + '.stdf', import.meta.url));
    const q = analyze(bytes).tests[0];
    await evidence.locator('button[aria-label^="' + run + ' ·"]').click();
    assert.equal(await evidence.locator('pre').textContent(), originalEvidence(bytes, q.source));
    assert.match(await evidence.locator('.source').textContent(), new RegExp('demo-' + file + '\\.stdf'));
  }
  await evidence.getByRole('button', { name: 'Last reference' }).click();
  assert.equal(await evidence.locator('.ref-list span').textContent(), '12 / 12');
  await evidence.getByRole('button', { name: 'First reference' }).click();
  assert.equal(await evidence.locator('.ref-list span').textContent(), '1 / 12');
  if (width <= 960) await page.locator('#back').click();
  await row.press('ArrowDown');
  assert.match(await evidence.textContent(), /PTR:1001/);
  await page.locator('#outcome').selectOption('unknown');
  assert.equal(await page.locator('.table-row').count(), 2);
  await page.locator('#outcome').selectOption('review');
  // The first two demo groups contain unknown, invalid or unexecuted results.
  assert.equal(await page.locator('.table-row').count(), 2);
  assert.match(await evidence.textContent(), /Δ fail ratio ∅.*Δ median ∅/);
  assert.equal(await evidence.locator('pre').count(), 1);
  await page.locator('#outcome').selectOption('fail');
  assert.equal(await page.locator('.table-row').count(), 6);
  await page.locator('#active-run').selectOption('a');
  assert.match(await evidence.locator('.source').textContent(), /Baseline/);
  await page.locator('#active-run').selectOption('b');
  await page.locator('#report').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: 'playwright-output/' + prefix + '-comparison-table-' + width + '.png' });
  await page.locator('#preview').click();
  assert.match(await page.locator('#pack').textContent(), /Comparative context/);
  assert.match(await page.locator('#budget').textContent(), /Comparisons\s+6 \/ 6/);
  await checkWidth(page);
  await page.keyboard.press('Escape');
  assert.ok(!(await page.locator('#context').isVisible()));
}
export async function checkInputs(page) {
  const file = (name, content) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(content) });
  await page.locator('#reset').click();
  await page
    .locator('#file-a')
    .setInputFiles(file('a.csv', 'test,status,result,unit,low,high\nT,FAIL,1,V,0,2\nX,PASS,1,V,0,2'));
  await page.waitForFunction(() => document.querySelector('#name-a').textContent === 'a.csv' && !document.querySelector('#file-b').disabled);
  await page
    .locator('#file-b')
    .setInputFiles(file('b.csv', 'test,status,result,unit,low,high\nT,FAIL,1,A,0,2\nY,UNKNOWN,1,A,0,2'));
  await page.waitForFunction(() => document.querySelector('#name-b').textContent === 'b.csv' && !document.querySelector('#analyze').disabled);
  await page.locator('#analyze').click();
  await page.locator('#report').waitFor();
  assert.match(await page.locator('#evidence').textContent(), /Units absent, mixed or different/);
  assert.match(await page.locator('#coverage').textContent(), /A only 1 · B only 1/);
  await page.locator('#outcome').selectOption('unknown');
  assert.equal(await page.locator('.table-row').count(), 1);
  assert.match(await page.locator('#evidence').textContent(), /No known/);
  await checkWidth(page);
  await page.locator('#remove-b').click();
  assert.equal(await page.locator('#evidence').textContent(), '');
  await page
    .locator('#file-a')
    .setInputFiles(
      file(
        'groups.csv',
        'test,status\n' + Array.from({ length: 40 }, (_, i) => 'test' + i + ',FAIL').join('\n'),
      ),
    );
  await page.locator('#analyze').click();
  await page.locator('#report').waitFor();
  await page.locator('#preview').click();
  assert.match(await page.locator('#budget').textContent(), /36…40/);
  await page.locator('#close').click();
  await page.locator('#format-a').selectOption('text');
  assert.equal(await page.locator('#report').isVisible(), false);
  await page.locator('#reset').click();
  const prefix = 'test,status,result,unit,low,high\nV,PASS,2,V,0,5\n';
  await page.locator('#format-a').selectOption('auto');
  await page.locator('#file-a').setInputFiles(file('base.csv', prefix + 'V,FAIL,4,V,0,5'));
  await page.waitForFunction(() => !document.querySelector('#file-b').disabled);
  await page.locator('#file-b').setInputFiles(file('candidate.csv', prefix + 'V,,4,V,0,5'));
  await page.waitForFunction(() => !document.querySelector('#analyze').disabled);
  await page.locator('#analyze').click();
  await page.locator('#report').waitFor();
  assert.match(await page.locator('#coverage').textContent(), /Incomplete coverage/);
  assert.match(await page.locator('#evidence').textContent(), /Δ fail ratio ∅.*Δ median ∅/);
  await page.locator('#tab-diagnostics').click();
  assert.equal(await page.locator('#evidence pre').textContent(), 'V,,4,V,0,5');
  await page.locator('#reset').click();
  await page.locator('#file-a').setInputFiles(file('empty.csv', ''));
  await page.locator('#status.error').waitFor();
  assert.match(await page.locator('#status').textContent(), /Empty/);
}
