import assert from "node:assert/strict";
import test from "node:test";

import {
  buildIssueBody,
  buildPullRequestBody,
  parseCmsPayload
} from "../ops/scripts/create-cms-publish-request.mjs";

function validPayload() {
  return JSON.stringify({
    source: "pages-cms",
    action: { name: "request_publication" },
    repository: {
      owner: "Westminster-HOA",
      repo: "westminster-hoa-portal",
      ref: "cms-content"
    },
    triggeredAt: "2027-01-02T12:00:00.000Z",
    triggeredBy: {
      name: "Board Editor",
      email: "editor@westminsterhoa.com",
      githubUsername: ""
    },
    inputs: {
      summary: "Update meeting information",
      reason: "The Board approved a revised meeting schedule."
    }
  });
}

test("CMS publication payload requires the cms-content branch and a reason", () => {
  const parsed = parseCmsPayload(
    validPayload(),
    "Westminster-HOA/westminster-hoa-portal"
  );
  assert.equal(parsed.ref, "cms-content");
  assert.equal(parsed.reason, "The Board approved a revised meeting schedule.");

  assert.throws(
    () => parseCmsPayload(
      JSON.stringify({
        ...JSON.parse(validPayload()),
        inputs: { summary: "Update", reason: "short" }
      }),
      "Westminster-HOA/westminster-hoa-portal"
    ),
    /reason/
  );
});

test("CMS publication artifacts require owner approval and preserve the reason", () => {
  const parsed = parseCmsPayload(
    validPayload(),
    "Westminster-HOA/westminster-hoa-portal"
  );
  const issue = buildIssueBody(parsed);
  const pullRequest = buildPullRequestBody(parsed, 42);
  assert.match(issue, /Reason for update/);
  assert.match(issue, /revised meeting schedule/);
  assert.match(pullRequest, /Closes #42/);
  assert.match(pullRequest, /@webmasterhoa/);
  assert.match(pullRequest, /starts as a draft/);
});
