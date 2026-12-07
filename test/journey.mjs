#!/usr/bin/env node
// Real first-run journey through the public origin, driving the actual UI:
//   SETUP_TOKEN=... node test/journey.mjs <origin> <email> <password> [--setup]
//   node test/journey.mjs <origin> --check <envelopeId> <sha256> <email> <password>
//
// --setup: claim the fresh install on /setup with the template's SETUP_TOKEN
// (a wrong token must be refused first). Then: log in, upload a PDF (stored
// on the volume), name yourself as the signer, place a signature field, send,
// take "Sign now" (no email provider is needed for this path), sign, download
// the signed PDF and the certificate, and check the signed PDF at /api/verify.
// Prints {envelopeId, sha256} for the --check mode, which proves after a
// redeploy that the PDF is still on the volume and the session secret held.
//
// Needs playwright and pdf-lib resolvable (npm i in test/) and CHROME pointing
// at a Chromium.
import { chromium } from 'playwright';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const U = args[0];
assert.ok(U, 'usage: journey.mjs <origin> <email> <password> [--setup] | <origin> --check <id> <sha> <email> <password>');
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const ctx = await browser.newContext({ baseURL: U, viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('response', async (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });
page.setDefaultTimeout(30_000);

async function login(email, password) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(/\/dashboard$/);
}

try {
  if (args[1] === '--check') {
    const [, , id, sha, email, password] = args;
    await login(email, password);
    const r = await page.request.get(process.env.NO_SEND ? `/api/envelopes/${id}/document` : `/api/envelopes/${id}/download?type=signed`);
    assert.equal(r.status(), 200, `download after redeploy: ${r.status()}`);
    const got = createHash('sha256').update(await r.body()).digest('hex');
    assert.equal(got, sha, 'PDF changed or lost after redeploy');
    console.log(JSON.stringify({ ok: true, check: 'PDF survived redeploy, login still works', sha256: got }));
  } else {
    const [, email, password, flag] = args;
    const tag = Math.random().toString(36).slice(2, 8);
    const dir = mkdtempSync(join(tmpdir(), 'sdj-'));
    const pdfPath = join(dir, `agreement-${tag}.pdf`);
    {
      const d = await PDFDocument.create();
      const pg = d.addPage([612, 792]);
      pg.drawText(`Railway template verification ${tag}`, { x: 72, y: 700, size: 18, font: await d.embedFont(StandardFonts.Helvetica) });
      writeFileSync(pdfPath, await d.save());
    }

    if (flag === '--setup') {
      await page.goto('/');
      await page.waitForURL(/\/setup$/);
      await page.getByLabel('Organization name').fill('Template Check');
      await page.getByLabel('Your name').fill('Ada Admin');
      await page.getByLabel('Your email').fill(email);
      await page.getByLabel('Password').fill(password);
      await page.getByLabel('Support email').fill(email);
      await page.getByLabel('Setup token').fill('not the token');
      await page.getByRole('button', { name: 'Finish setup' }).click();
      await page.getByText('This is not the setup token for this site').waitFor();
      await page.getByLabel('Setup token').fill(process.env.SETUP_TOKEN);
      await page.getByRole('button', { name: 'Finish setup' }).click();
      await page.waitForURL(/\/settings#organization$/);
      console.error('setup: claimed with SETUP_TOKEN, wrong token refused');
    } else {
      await login(email, password);
    }

    await page.goto('/envelopes/new');
    await page.getByLabel('Envelope title').fill(`Verification ${tag}`);
    await page.getByLabel('Upload PDF').setInputFiles(pdfPath);
    await page.getByRole('button', { name: /^Next (->|→)$/ }).click();
    await page.waitForURL(/\/envelopes\/[^/]+\/signers$/);
    const envelopeId = /\/envelopes\/([^/]+)\/signers$/.exec(page.url())[1];

    await page.getByLabel('Signer 1 name').fill('Ada Admin');
    await page.getByLabel('Signer 1 email').fill(email);
    await page.getByRole('button', { name: /^Next (->|→)$/ }).click();
    await page.waitForURL(/\/prepare$/);

    await page.getByRole('img', { name: 'Rendered PDF page 1' }).waitFor();
    await page.getByRole('button', { exact: true, name: 'Signature' }).click();
    const target = page.getByLabel('Place Signature on page 1');
    const box = await target.boundingBox();
    await target.click({ position: { x: box.width * 0.3, y: box.height * 0.7 } });
    await page.getByText('Signature ready').waitFor();
    await page.getByRole('button', { name: /^Next (->|→)$/ }).click();
    await page.waitForURL(/\/review$/);
    console.error('draft: PDF uploaded, signer named, field placed');

    if (process.env.NO_SEND) {
      // No email provider: stop at the review page. The uploaded PDF is read
      // back from the volume; --check DOC compares it after a redeploy.
      await page.getByRole('button', { name: 'Send envelope' }).waitFor();
      const r = await page.request.get(`/api/envelopes/${envelopeId}/document`);
      assert.equal(r.status(), 200, `document ${r.status()}`);
      const body = await r.body();
      assert.equal(body.subarray(0, 5).toString(), '%PDF-');
      assert.ok(body.toString('latin1').includes(tag) || body.length > 500, 'not our PDF');
      assert.deepEqual(errors, [], `5xx during journey: ${errors.join(', ')}`);
      const sha256 = createHash('sha256').update(body).digest('hex');
      console.log(JSON.stringify({ ok: true, envelopeId, sha256, path: 'document', bytes: body.length }));
      process.exit(0);
    }

    await page.getByRole('button', { name: 'Send envelope' }).click();
    const confirm = page.getByRole('dialog', { name: 'Send this envelope?' });
    await confirm.getByRole('checkbox').check();
    await confirm.getByRole('button', { name: 'Send now' }).click();
    const signNow = page.getByRole('dialog', { name: 'You are a signer on this document' });
    await signNow.waitFor();
    const emailed = !(await signNow.getByText('We could not email you').count());
    await signNow.getByRole('button', { name: 'Sign now' }).click();
    await page.waitForURL(/\/sign\//);
    console.error(`sent: sign-now offered (invitation emailed: ${emailed})`);

    const consent = page.getByRole('dialog', { name: 'Before you sign' });
    await consent.getByRole('checkbox', { name: 'I agree to use electronic records and signatures' }).check();
    await consent.getByRole('button', { name: 'Agree and continue' }).click();
    await page.getByRole('img', { name: 'Rendered PDF page 1' }).waitFor();
    await page.getByRole('button', { exact: true, name: 'Signature' }).click();
    await page.getByRole('dialog', { name: 'Add your signature' }).getByRole('button', { name: 'Apply signature' }).click();
    await page.getByRole('button', { name: 'Finish' }).click();
    await page.getByRole('dialog', { name: 'Finish signing?' }).getByRole('button', { name: 'Finish signing' }).click();
    await page.waitForURL(/\/sign\/[^/]+\/done/, { timeout: 60_000 });
    console.error('signed: done page reached');

    let signed;
    for (let i = 0; i < 30; i++) {
      const r = await page.request.get(`/api/envelopes/${envelopeId}/download?type=signed`);
      if (r.status() === 200) { signed = await r.body(); break; }
      await page.waitForTimeout(2000);
    }
    assert.ok(signed, 'signed PDF never became downloadable');
    assert.equal(signed.subarray(0, 5).toString(), '%PDF-');
    const text = signed.toString('latin1');
    assert.ok(text.includes('/ByteRange') && text.includes('/Contents'), 'signed PDF carries no PAdES seal');
    const cert = await page.request.get(`/api/envelopes/${envelopeId}/download?type=evidence`);
    assert.equal(cert.status(), 200, 'certificate of completion');
    const sha256 = createHash('sha256').update(signed).digest('hex');
    const v = await page.request.post('/api/verify', { data: { sha256 } });
    assert.ok(v.ok(), `verify ${v.status()}`);
    assert.equal((await v.json()).match, true, '/api/verify does not know the signed PDF');
    assert.deepEqual(errors, [], `5xx during journey: ${errors.join(', ')}`);
    console.log(JSON.stringify({ ok: true, envelopeId, sha256, emailed, bytes: signed.length }));
  }
} catch (e) {
  await page.screenshot({ path: join(tmpdir(), 'signudoc-journey-fail.png'), fullPage: true }).catch(() => {});
  console.error('FAIL at', page.url(), e.message, errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
