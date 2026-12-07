# SignuDoc on Railway

Railway template for [SignuDoc](https://github.com/NYLLON-SOFTWARE/SignuDoc) v0.9.7, the open source DocuSign alternative. Upstream is built for Vercel and ships no container image. This repo builds one from the tagged release and adds a boot script that does what Vercel does around the app.

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/signudoc-official-release)

Published 2026-12-08 as **SignuDoc (Official Release)**, template `6d06b10f-cdba-43b6-92b5-2817d82afd63` in Auromations.

The deployer guide is the marketplace listing: [TEMPLATE_OVERVIEW.md](TEMPLATE_OVERVIEW.md).

## Topology

| Service | Image | Public | Volume |
|---|---|---|---|
| SignuDoc | `ghcr.io/hmseeb/signudoc-railway:0.9.7` | yes, port 3000 | `/data` (PDFs in `/data/storage`) |
| Postgres | `ghcr.io/railwayapp-templates/postgres-ssl:18` | no | `/var/lib/postgresql/data` |

Every decision and its evidence is in the `$note` keys of [template.json](template.json), the build sheet. Short version:

- [Dockerfile](Dockerfile): `git clone --branch v0.9.7`, `npm ci`, `next build`, prune dev dependencies. App code untouched.
- [railway/boot.mjs](railway/boot.mjs), the image CMD, does four things. It makes the storage dir inside the volume, runs migrations (retrying while Postgres starts), and starts `next start -H ::` so the app answers on IPv6 and IPv4. Once a day it also POSTs `/api/internal/retention` and `/api/internal/webhooks` with `CRON_SECRET`, as Vercel's cron does.
- `STRICT_SECRETS=1` with generated `BETTER_AUTH_SECRET` and `CRON_SECRET`. A generated `SETUP_TOKEN` guards the first-run setup page.
- `RESEND_API_KEY` is a required prompt. Without a key, upstream refuses every send (503). With an invalid key, the send fails with a 500.
- `CLIENT_IP_HEADER=x-real-ip`: Railway's edge overwrites that header (verified with a forged value), so the signing audit trail records each visitor's real address.

## Files

| File | What it does |
|---|---|
| `template.json` | Build sheet. Source of truth for the template config |
| `Dockerfile`, `railway/boot.mjs` | The image. Built and pushed by `.github/workflows/image.yml` after the contract test passes |
| `upsert.py` | `template.json` to the Railway template (Auromations by default), with field-by-field read-back |
| `build_source.py` | Builds a live project from the sheet (pass a project id from `railway init`) |
| `deploy_as_stranger.py` | `templateDeployV2` into a fresh project, like the deploy button |
| `status.py` | Latest deployment per service, `--logs <svc>` |
| `publish.py` | Name, icon, description, listing, then `templatePublish` |
| `test/contract.sh` | The image against a real Postgres and a volume with `lost+found`: migrations, IPv4 and IPv6, healthcheck 200, storage path, scheduler with bearer, internal route closed without it, second boot |
| `test/journey.mjs` | Real UI journey on a live URL (Playwright): setup with the token (wrong token refused), upload, signer, field, send, sign now, download, `/api/verify`. `NO_SEND=1` stops at the review page and hashes the stored PDF. `--check` re-reads it after a redeploy |

## Verified (2026-12-08)

- `test/contract.sh` PASS locally and in CI (linux/amd64) before push.
- Source project in My Projects: healthy. A forged `X-Real-IP` was ignored and the real client address recorded. Journey with `NO_SEND=1` passed: setup claimed with `SETUP_TOKEN`, the wrong token was refused, PDF uploaded, signer named, signature field placed, review page reached, stored PDF read back. After a fresh `serviceInstanceDeployV2`, the same PDF (same SHA-256) and the admin login were still there.
- Stranger deploy of the template into a fresh project: both services SUCCESS on the first deploy, and the same journey and redeploy check passed.

**Not verified:** sending, signing and the completion emails on Railway. They need a real Resend key, which was not available. Locally the image refuses to send with no key (503) and with an invalid one (500), as upstream does.
