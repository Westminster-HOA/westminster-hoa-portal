# Westminster HOA Pages CMS Worker

Production URL: `https://edit.westminsterhoa.com`

This self-hosted Pages CMS Worker lets approved non-technical collaborators edit
only the public Markdown files exposed by the repository's `.pages.yml`.
Production publication remains behind the normal GitHub pull request review
and `content-production` environment approval.

## One-time setup

1. Confirm the Cloudflare account is Workers Paid before production use.
2. Create production and staging D1 databases.
3. Replace the placeholder D1 IDs in `wrangler.jsonc` and
   `wrangler.staging.jsonc`.
4. Run `npm run setup:github-app -- --base-url edit.westminsterhoa.com`.
5. Add only the requested repository to the GitHub App installation.
6. Configure the Worker secrets in Cloudflare:
   - `BETTER_AUTH_SECRET`
   - `CRYPTO_KEY`
   - `GITHUB_APP_NAME`
   - `GITHUB_APP_CLIENT_ID`
   - `GITHUB_APP_CLIENT_SECRET`
   - `GITHUB_APP_ID`
   - `GITHUB_APP_PRIVATE_KEY`
   - `GITHUB_APP_WEBHOOK_SECRET`
7. Set `ADMIN_EMAILS=webmaster@westminsterhoa.com` as a Worker variable.
8. Run migrations and deploy:

```sh
npm install
npm run migrate:remote
npm run build
npm run deploy
```

Never commit `.env.local`, generated secrets, GitHub App private keys, or Worker
secret values.

## Branch and publishing model

- Editors work on `cms-content`.
- Each save is one Git commit by that editor.
- Pushes to `cms-content` build and deploy the portal staging preview.
- Editors click **Request publication**, explain the reason, and create a
  tracked issue plus draft pull request.
- `@webmasterhoa` reviews the reason and staging preview, marks the PR ready,
  approves it, and merges.
- Merge to `main` runs the existing `Release Portal Content` workflow.
- Production requires the existing protected `content-production` environment
  approval.

## Local development

The generated `.env.local` is intentionally ignored by Git. Run:

```sh
npm install
npm run migrate -- --local
npm run dev
```
