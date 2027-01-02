---
title: Website Content Editor Guide
robots: noindex
---

# Website Content Editor Guide

This guide is for approved HOA editors. You do not need to use GitHub, write
Markdown, or understand deployments.

## What you can edit

The editor exposes only approved public website pages:

- neighborhood overview;
- news and events;
- pool and tennis amenities;
- mailboxes, trash, and utilities;
- new resident and realtor guide;
- board of directors;
- meetings and minutes;
- dues and assessments;
- contact and emergency information.

You cannot edit private resident data, invoicing workflows, legal/deployment
settings, `.github` workflows, or Pages CMS configuration.

## First-time setup

1. Open `https://edit.westminsterhoa.com`.
2. Sign in using the invited HOA email address.
3. Select the `cms-content` branch.
4. Open the page you need from the left sidebar.

If you cannot see the `cms-content` branch, stop and ask the administrator. Do
not select `main`.

## Make an update

1. Open the page.
2. Edit the title, search description, and page body fields.
3. Use plain, factual language.
4. Upload only WebP website images, no larger than 2 MB.
5. Add meaningful image alt text.
6. Select **Save**.
7. Enter a commit message that explains what changed. The system records your
   identity with the saved commit.

Your save remains on the `cms-content` branch. It does not publish to the
public website.

## Preview the change

1. Wait for the CMS preview build to finish.
2. Open the staging preview link shown in Pages CMS.
3. Check desktop and phone layouts.
4. Verify links, images, dates, names, numbers, and spelling.
5. If something is wrong, return to Pages CMS, correct it, and Save again.

## Request production publication

When the staging preview is correct:

1. Select **Request publication**.
2. Enter a short summary.
3. Enter the reason for the change and identify who approved it.
4. Add an existing issue number only if one already tracks the work.
5. Confirm the request.

This creates:

- a GitHub issue that records the requested reason;
- a draft pull request for the exact committed content changes;
- a review request for `@webmasterhoa`.

Do not merge the pull request. The final production approval belongs to
`@webmasterhoa`.

## After publication

1. Wait for `@webmasterhoa` to approve the pull request and environment gate.
2. Confirm the change appears on `https://westminsterhoa.com`.
3. Keep the issue open if follow-up corrections are required.
4. Report broken pages or unexpected production behavior immediately.

## Common stop conditions

Stop and contact the administrator if:

- the `cms-content` branch is unavailable;
- you are prompted to edit `main`;
- the preview fails to build;
- an upload is rejected;
- the save shows a conflict;
- you cannot provide a clear reason/approval for the change;
- the change involves resident personal data or a restricted document.

## Access removal

An administrator removes the collaborator invitation from Pages CMS and
verifies that the editor can no longer open the project. Removing access does
not erase prior commits or issue history.
