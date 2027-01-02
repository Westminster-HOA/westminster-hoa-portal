# Pages CMS operating plan

## Purpose

Pages CMS provides a simple content editor at
`https://edit.westminsterhoa.com`. It is not a public resident service. It is an
authenticated administrative Worker that edits only the public pages declared
in `.pages.yml`.

The CMS stores content in this GitHub repository, not in a separate CMS
database. Pages CMS uses D1 only for its own authentication, invitation,
session, cache, and application state.

## Chosen rollout

- User-facing URL: `https://edit.westminsterhoa.com`
- Internal Worker name: `westminster-hoa-cms`
- Staging Worker name: `westminster-hoa-cms-staging`
- Content branch: `cms-content`
- Production branch: `main`
- Preview site: existing Cloudflare portal staging Worker
- Repository owner/final approver: `@webmasterhoa`
- Source-of-truth format: Git-tracked Markdown with YAML front matter

## Access model

Managers sign in through GitHub and have repository write access. Approved
non-technical collaborators receive email invitations and do not need a GitHub
account or repository access.

Collaborators may edit only:

- the fixed files in `.pages.yml`;
- WebP media in `docs/assets/images/cms`;
- the `Request publication` action.

They cannot:

- create, rename, or delete the exposed fixed files;
- edit `.pages.yml` from Pages CMS;
- edit `.github` workflows;
- access private invoicing, resident, or credential data;
- commit directly to `main`;
- bypass the pull request and environment approval gates.

## Save, preview, approval, publication

1. Collaborator opens `cms-content` in Pages CMS.
2. The editor changes one approved public page and saves.
3. Pages CMS creates a commit attributed to that editor.
4. `cms-preview.yml` validates the content, runs the site build/tests, and
   deploys the portal staging preview.
5. Collaborator reviews the staging page.
6. Collaborator runs **Request publication** and must provide:
   - short summary;
   - reason for the update;
   - optional existing issue number.
7. The workflow creates or updates a tracked issue and draft pull request.
8. `@webmasterhoa` reviews the content, issue reason, staging preview, and diff.
9. `@webmasterhoa` marks the PR ready, approves it, and merges.
10. Merge to `main` runs `release-content.yml`.
11. The protected `content-production` GitHub environment requires the final
    production approval before deployment.

This adds the same explicit final approval gate used by code releases.

## One-time infrastructure setup

The following external setup cannot be committed as source code:

1. ~~Create the `westminster-hoa-pagescms` production D1 database.~~
2. ~~Create the `westminster-hoa-pagescms-staging` D1 database.~~
3. ~~Put their real IDs in `workers/cms/wrangler*.jsonc`.~~
4. ~~Create the `edit.westminsterhoa.com` custom domain/route in Cloudflare.~~
5. ~~Register the Pages CMS GitHub App for
   `Westminster-HOA/westminster-hoa-portal`.~~
6. ~~Restrict the GitHub App installation to this repository.~~
7. ~~Add the generated GitHub App and authentication values as Worker secrets.~~
8. ~~Set `ADMIN_EMAILS=webmaster@westminsterhoa.com`.~~
9. ~~Run production and staging D1 migrations.~~
10. Create and protect the `cms-content` branch after the CMS implementation PR
    is merged.
11. Invite the initial collaborator using a second email address and test the
    complete save/preview/request/review flow.
12. Confirm `content-production` has required reviewers enabled and includes
    `@webmasterhoa`.

## GitHub settings required

- Branch `cms-content`: require changes through the Pages CMS GitHub App path;
  do not protect it in a way that prevents approved collaborator saves.
- Branch `main`: require pull requests and passing checks.
- Require review by `@webmasterhoa` for CMS publication PRs.
- Keep `content-production` as a required protected environment with final
  reviewer approval.
- Limit `cms-publish-request.yml` to `contents: read`, `issues: write`, and
  `pull-requests: write`.

## Monitoring within the 10-check cap

The current monitoring plan is already at its configured cap of 10 checks, and
the existing resident-facing services are higher priority. The CMS editor will
not receive an isolated external monitor.

The initial plan is:

- validate/build/deploy the CMS during the existing `Release Workers`
  workflow;
- smoke-test the CMS staging Worker during release;
- rely on Cloudflare Workers logs and traces for the admin-only service;
- monitor publication success through the GitHub issue/PR and Actions status;
- do not expose a resident-facing CMS failure as an ordinary portal outage.

If a permanent external CMS probe becomes necessary later, first retire or
consolidate one existing check and update the monitoring plan without exceeding:

- 10 configured checks;
- the 1,110 monthly API-run budget.

Suggested reserved endpoint: `https://edit.westminsterhoa.com/ready`.

## Rollback and recovery

- Content rollback: revert the CMS pull request commit through GitHub; do not
  edit generated `site/`.
- Deployment rollback: use the existing Cloudflare Worker version rollback.
- Lost collaborator access: remove/reinvite the collaborator in Pages CMS.
- Conflict: choose the reviewed field values in Pages CMS; do not overwrite
  unseen changes.
- Failed preview: correct the content on `cms-content`; the draft PR remains
  available for review.
- Failed production deployment: keep the PR merged state as audit evidence,
  revert the content commit, and rerun the protected release.

## User documentation

The non-technical editor guide is
[`docs/CMS-EDITOR-GUIDE.md`](../docs/CMS-EDITOR-GUIDE.md).
