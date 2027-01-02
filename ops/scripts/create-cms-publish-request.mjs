import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const CMS_BRANCH = "cms-content";
const BASE_BRANCH = "main";
const APPROVER = "webmasterhoa";

export function parseCmsPayload(rawPayload, repository) {
  let payload;
  try {
    payload = JSON.parse(String(rawPayload || ""));
  } catch {
    throw new Error("The Pages CMS payload is not valid JSON.");
  }

  const ref = payload.repository?.ref;
  const owner = payload.repository?.owner;
  const repo = payload.repository?.repo;
  const summary = String(payload.inputs?.summary || "").trim();
  const reason = String(payload.inputs?.reason || "").trim();
  const issue = payload.inputs?.issue;

  if (payload.source !== "pages-cms") {
    throw new Error("This workflow accepts Pages CMS requests only.");
  }
  if (payload.action?.name !== "request_publication") {
    throw new Error("Unexpected Pages CMS action.");
  }
  if (ref !== CMS_BRANCH) {
    throw new Error(`Publication requests must come from the ${CMS_BRANCH} branch.`);
  }
  if (`${owner}/${repo}` !== repository) {
    throw new Error("The Pages CMS repository does not match this workflow repository.");
  }
  if (summary.length < 5) {
    throw new Error("Provide a short publication summary of at least 5 characters.");
  }
  if (reason.length < 10) {
    throw new Error("Provide a reason for the content update of at least 10 characters.");
  }
  if (issue && (!Number.isInteger(Number(issue)) || Number(issue) < 1)) {
    throw new Error("The existing issue number must be a positive integer.");
  }

  return {
    repository,
    ref,
    summary,
    reason,
    issue: issue ? Number(issue) : null,
    editor: {
      name: String(payload.triggeredBy?.name || "Unknown editor"),
      email: String(payload.triggeredBy?.email || ""),
      githubUsername: String(payload.triggeredBy?.githubUsername || "")
    },
    triggeredAt: String(payload.triggeredAt || new Date().toISOString())
  };
}

export function buildIssueBody(request) {
  const editor = request.editor.githubUsername
    ? `@${request.editor.githubUsername}`
    : request.editor.email || request.editor.name;
  return [
    "## Content update request",
    "",
    `- Summary: ${request.summary}`,
    `- Editor: ${editor}`,
    `- CMS branch: \`${request.ref}\``,
    `- Requested: ${request.triggeredAt}`,
    "",
    "## Reason for update",
    "",
    request.reason,
    "",
    "## Approval checkpoints",
    "",
    "- [ ] Content preview reviewed",
    "- [ ] Automated content validation passed",
    "- [ ] Pull request reviewed by the repository owner",
    "- [ ] Final production approval granted by `@webmasterhoa`"
  ].join("\n");
}

export function buildPullRequestBody(request, issueNumber) {
  return [
    `Closes #${issueNumber}`,
    "",
    buildIssueBody(request),
    "",
    "## Publication gate",
    "",
    `This pull request starts as a draft. @${APPROVER} must review the rendered staging preview, mark the PR ready, approve it, and allow the protected \`content-production\` environment approval before production deployment.`,
    "",
    "Do not merge from Pages CMS. Production publication requires the normal GitHub review and environment approval process."
  ].join("\n");
}

function runGh(args, input) {
  return execFileSync("gh", args, {
    encoding: "utf8",
    input,
    stdio: ["pipe", "pipe", "pipe"]
  }).trim();
}

export function createCmsPublishRequest(rawPayload, repository, githubToken) {
  if (!githubToken) throw new Error("GH_TOKEN is required to create the issue and pull request.");
  process.env.GH_TOKEN = githubToken;
  const request = parseCmsPayload(rawPayload, repository);
  const issueTitle = `[CMS] ${request.summary}`;
  const issueBody = buildIssueBody(request);
  let issueNumber = request.issue;
  let issueUrl;

  if (issueNumber) {
    const issue = JSON.parse(runGh([
      "issue",
      "view",
      String(issueNumber),
      "--repo",
      request.repository,
      "--json",
      "number,state,url"
    ]));
    if (issue.state !== "OPEN") {
      throw new Error(`Referenced issue #${issueNumber} is not open.`);
    }
    issueUrl = issue.url;
    runGh([
      "issue",
      "comment",
      String(issueNumber),
      "--repo",
      request.repository,
      "--body-file",
      "-"
    ], issueBody);
  } else {
    issueUrl = runGh([
      "issue",
      "create",
      "--repo",
      request.repository,
      "--title",
      issueTitle,
      "--body-file",
      "-"
    ], issueBody);
    const match = issueUrl.match(/\/issues\/(\d+)$/);
    if (!match) throw new Error("GitHub did not return the created issue URL.");
    issueNumber = Number(match[1]);
  }

  const prTitle = `CMS: ${request.summary}`;
  const prBody = buildPullRequestBody(request, issueNumber);
  const existingPullRequests = JSON.parse(runGh([
    "pr",
    "list",
    "--repo",
    request.repository,
    "--head",
    request.ref,
    "--base",
    BASE_BRANCH,
    "--state",
    "open",
    "--json",
    "number,url"
  ]));

  let prUrl;
  if (existingPullRequests.length) {
    prUrl = existingPullRequests[0].url;
    runGh([
      "pr",
      "edit",
      String(existingPullRequests[0].number),
      "--repo",
      request.repository,
      "--title",
      prTitle,
      "--body-file",
      "-",
      "--add-reviewer",
      APPROVER
    ], prBody);
  } else {
    prUrl = runGh([
      "pr",
      "create",
      "--repo",
      request.repository,
      "--base",
      BASE_BRANCH,
      "--head",
      request.ref,
      "--title",
      prTitle,
      "--body-file",
      "-",
      "--draft",
      "--reviewer",
      APPROVER
    ], prBody);
  }

  return { issueUrl, issueNumber, prUrl, approver: APPROVER };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = createCmsPublishRequest(
    process.env.CMS_PAYLOAD,
    process.env.GITHUB_REPOSITORY,
    process.env.GH_TOKEN
  );
  console.log(JSON.stringify(result));
}
