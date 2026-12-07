# Deploy and Host SignuDoc on Railway

SignuDoc is an open source e-signature platform and DocuSign alternative. Upload a PDF, name up to 25 signers who sign in order or at the same time, place signature, date, text and choice fields, and send. Signers sign in the browser without an account. Every finished PDF is sealed against tampering and comes with a certificate of completion and a hash-chained audit trail.

## About Hosting SignuDoc

This template runs SignuDoc v0.9.7 as two services:

- **SignuDoc**: the web app and API. It is built from the tagged release with the app code unchanged. PDFs, sealed copies and certificates are kept on this service's volume.
- **Postgres**: the database, with its own volume.

SignuDoc is written for Vercel, where the platform runs database migrations at build time and calls the app's daily cron routes. This template does both for you. Migrations run on every boot. The app also calls its own cleanup, reminder and webhook retry routes once a day. You fill in one thing, your Resend API key. Every secret is generated.

## Common Use Cases

- Send contracts, NDAs, offer letters and agreements for signature without per-seat fees
- Collect signatures in a set order, or from several people at the same time, with automatic reminders and deadlines
- Send and track envelopes from your own app through the REST API and signed webhooks, or embed the signing page in your site
- Keep signed documents and their audit trails in your own database, with SSO, two-step sign-in and an optional FDA 21 CFR Part 11 mode

## Dependencies for SignuDoc Hosting

- Postgres (included)
- A persistent volume for documents (included)
- A Resend account and API key, for signing invitations and finished copies. The free plan covers about 20 two-signer documents a day

### Deployment Dependencies

- SignuDoc: https://github.com/NYLLON-SOFTWARE/SignuDoc
- Self-hosting guide: https://github.com/NYLLON-SOFTWARE/SignuDoc/blob/main/docs/self-hosting.md
- Resend API keys: https://resend.com/api-keys
- This template's image and build files: https://github.com/hmseeb/signudoc-railway-template

### Implementation Details

**Before you deploy.** Create a Resend API key at resend.com/api-keys. Give it full access, so SignuDoc can add your sending domain for you. The deploy form asks for it as `RESEND_API_KEY`. SignuDoc cannot send documents without it.

**First login.** When the SignuDoc service is active, open its Variables tab and copy `SETUP_TOKEN`. Then open the public URL. A new install opens a setup page that asks for that token. There you name your organization, give a support email address, and create the first account, which becomes the administrator. The token stops anyone who finds the URL before you from claiming the install.

**Sending email.** Until you verify a domain, Resend sends only to the email address of your Resend account. That is enough to try a document on yourself. To send to anyone, go to Settings, Organization in SignuDoc and enter an address at your own domain under "Send email from". The page lists the DNS records to add and checks them for you.

**Signing yourself.** If you are one of the signers, SignuDoc offers to let you sign as soon as you send, without waiting for the email.

**Custom domain.** Add the domain to the SignuDoc service. Then set `APP_URL` on the SignuDoc service to `https://YOUR_DOMAIN` and redeploy. Signing links and emails use that address.

**Keep the secrets.** `BETTER_AUTH_SECRET` encrypts the document seal key and two-step sign-in secrets. Do not change it after the first boot. If you do, everyone is signed out, authenticator codes stop working, and new PDFs are sealed under a new certificate.

**The seal.** Each install creates its own self-signed seal on first use. PDF readers show tampering, but list the signer as unverified. For a seal that readers trust, set `SEAL_P12_BASE64` and `SEAL_P12_PASSWORD` to a document-signing certificate. Add `SEAL_TIMESTAMP_URL` for long-term validation.

**Audit trail addresses.** `CLIENT_IP_HEADER` is set to `x-real-ip`, which Railway's edge always overwrites. The signing audit trail and the rate limits therefore record each visitor's real address, and a visitor cannot forge it.

**Optional features.** These are all set on the SignuDoc service: single sign-on over OIDC (`SSO_ISSUER`, `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET`), eIDAS advanced or qualified signatures through eID Easy or a CSC provider, and `MAX_SIGNERS_PER_ENVELOPE` up to 100. Each one is described in the self-hosting guide.

**Backups.** Documents live on the SignuDoc volume and records in Postgres. Turn on Railway volume backups for both services.

**Troubleshooting**

- *"Email is not connected" when sending.* `RESEND_API_KEY` is empty or wrong. Fix it on the SignuDoc service and redeploy.
- *The signer never gets the email.* The sending domain is not verified yet. Until it is, Resend delivers only to your Resend account's own address. See Settings, Organization.
- *"This is not the setup token for this site".* Copy `SETUP_TOKEN` again from the SignuDoc service's Variables tab.
- *Links in emails point at the old address after adding a domain.* Update `APP_URL` and redeploy.

**Upgrading.** Change the SignuDoc image tag to a newer `ghcr.io/hmseeb/signudoc-railway` release. Migrations run on boot.

## Why Deploy SignuDoc on Railway?

Railway is a singular platform to deploy your infrastructure stack. Railway will host your infrastructure so you don't have to deal with configuration, while allowing you to vertically and horizontally scale it.

By deploying SignuDoc on Railway, you are one step closer to supporting a complete full-stack application with minimal burden. Host your servers, databases, AI agents, and more on Railway.
