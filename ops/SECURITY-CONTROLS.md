# Security control baseline

This register translates the provider-neutral intent of AWS Security Hub CSPM
controls to the portal's Cloudflare Workers and GitHub architecture. AWS
service-specific controls do not apply unless the architecture introduces the
corresponding AWS resource.

Status means:

- **Implemented**: source or live configuration provides the control.
- **Configured externally**: implemented in Cloudflare or GitHub but not
  reproduced in this repository.
- **Periodic review**: evidence is operational and must be checked on the
  stated cadence.
- **Not applicable**: the protected resource does not exist in this architecture.

## System of record

- **GitHub is authoritative.** This file contains the control intent, status,
  review cadence, and links to repository evidence. Code, workflow, and
  dependency policies are changed here through reviewed pull requests.
- **Aikido supplies automated evidence.** Code, dependency, secret, license, and
  CI findings should be linked to controls rather than copied into this file.
  Aikido findings do not replace the Cloudflare or GitHub account-level reviews.
- **Port presents ownership and posture.** Port should model this service,
  repositories, owners, open exceptions, and review dates, and link back to
  this baseline and Aikido findings. Port is not a second copy of the control
  prose and should not independently mark a control as passed.
- **Cloudflare and GitHub remain authoritative for live configuration.**
  Evidence for account MFA, token scopes, WAF, audit retention, and DNS/email
  policy comes from those platforms rather than from a manually duplicated
  dashboard in Port.

When evidence disagrees, resolve the live platform state first, update this
register through GitHub review, and then refresh Port's derived posture.

## Identity and access

| Control intent | Status | Implementation and evidence | Review |
| --- | --- | --- | --- |
| Require strong human authentication | Periodic review | Cloudflare account MFA, GitHub organization MFA, and protected release environments | Quarterly access review |
| Apply least privilege | Periodic review | Scoped Cloudflare deployment token, GitHub environment secrets, Worker service bindings, and read-only public MCP tools | Semiannual token-scope review |
| Separate staging and production | Implemented | Isolated Wrangler configurations, bindings, data stores, and GitHub staging/production environments | Every release |
| Protect privileged releases | Implemented | Pull-request validation, staging deployment and smoke tests, production environment approval, and versioned promotion in `.github/workflows/release-workers.yml` | Every release |
| Prevent long-lived session use | Implemented | Short-lived Directory sessions and signed, expiring OAuth consent; single-use MCP authorization codes | At authentication changes |

## Network, API, and application protection

| Control intent | Status | Implementation and evidence | Review |
| --- | --- | --- | --- |
| Encrypt public traffic | Implemented | Cloudflare Universal SSL, TLS 1.2 minimum, HSTS, and CAA issuance policy | Monthly and on DNS changes |
| Restrict certificate issuance | Implemented | CAA records permit Cloudflare's supported partner CAs and report violations to the board mailbox | Monthly |
| Protect DNS integrity | Configured externally | DNSSEC enabled in Cloudflare; registrar DS publication is tracked through DNSSEC status and DNS queries | Until active, then monthly |
| Filter malicious web traffic | Configured externally | Cloudflare managed WAF and L7 DDoS protections; zone security level set to medium | Quarterly |
| Protect forms from automation | Implemented | Turnstile verification, strict origin checks, input limits, and rate limiting | At form changes |
| Enforce browser isolation | Implemented | Nonce-based CSP, `frame-ancestors 'none'`, X-Frame-Options, `object-src 'none'`, and restricted permissions/referrer policy | Every release |
| Enforce API request authorization | Implemented | Same-origin validation, explicit HTTP methods, Turnstile for writes, OAuth/PKCE for protected MCP access, and service-to-service bindings | Every API change |
| Expose private services only as intended | Implemented | Workers.dev and preview URLs disabled for private Directory and Forms services after production release | Every release |

## Data, secrets, and privacy

| Control intent | Status | Implementation and evidence | Review |
| --- | --- | --- | --- |
| Keep non-public data out of search | Implemented | Separate public and private boundaries; search receives approved public portal, Data Room, event, weather, and financial data only | At index changes |
| Protect provider credentials | Configured externally | Cloudflare Worker secrets and GitHub environment secrets; credentials are not committed to source | Semiannual access and secrets review |
| Redact sensitive logs | Implemented | Structured logging removes credentials, tokens, resident data, request bodies, and upstream URLs | At logging changes |
| Encrypt stored data | Configured externally | Cloudflare-managed encryption for D1, Durable Objects, R2, and Worker configuration; application does not manage plaintext storage | When storage services change |
| Protect resident directory data | Implemented | Zoho remains the encrypted system of record; the Directory Worker fetches records over TLS, does not persist copies, and returns `no-store` responses with no search/index path | At Directory or data-source changes |
| Protect identity flow cookies | Implemented | Auth0 OIDC state, PKCE, and verified resident identity cookies use AES-GCM encryption with a Worker secret; cookies are HttpOnly, Secure, and SameSite | At authentication changes |
| Limit data retention | Periodic review | Public Data Room is intentionally durable; operational monitoring history currently targets 30 days | Annual data inventory review |
| Protect email identity | Implemented with transition | SPF includes known Google, Cloudflare, and Zoho senders; DKIM remains published; DMARC is staged at `p=quarantine; pct=25` with reports | Weekly until full enforcement |

## Software supply chain and configuration

| Control intent | Status | Implementation and evidence | Review |
| --- | --- | --- | --- |
| Pin build actions and tools | Implemented | GitHub Actions are pinned by commit SHA; Wrangler and Zensical versions are pinned | At dependency changes |
| Use reproducible dependency installs | Implemented | `npm ci` consumes package lockfiles and Python requirements pin Zensical | Every release |
| Detect vulnerable dependencies | Configured externally | Dependabot configuration opens monthly update PRs for Python, npm workspaces, and GitHub Actions; GitHub security alerts remain account settings | Monthly |
| Prevent unauthorized dependency changes | Implemented | Dependency updates pass the same validation and protected release workflow as other software changes | Every dependency PR |
| Detect secrets in source | Periodic review | GitHub secret scanning and push protection should remain enabled for the repository | Quarterly |
| Prevent infrastructure drift | Implemented | Worker resources are represented in Wrangler configuration and releases are versioned and tagged | Every release |
| Maintain infrastructure configuration evidence | Periodic review | DNS and Cloudflare account configuration are audited separately from code; private operations documentation records change evidence | After account/DNS changes |

## Logging, monitoring, and detection

| Control intent | Status | Implementation and evidence | Review |
| --- | --- | --- | --- |
| Retain operational logs | Configured externally | Cloudflare Workers observability and traces are enabled; monitor history retention targets 30 days | Quarterly retention review |
| Detect service degradation | Implemented | Readiness, contract, and smoke tests cover staging and production services against documented SLOs | Every release and monitor run |
| Alert on failures | Implemented | Monitoring policies use retries, consecutive-failure paging, and release smoke retries in `ops/monitoring/slo.json` | Monthly |
| Audit privileged changes | Configured externally | Cloudflare audit logs and GitHub audit/review history are the authoritative change records | Monthly |
| Publish a vulnerability-reporting channel | Implemented | `/.well-known/security.txt` identifies the board mailbox and canonical policy URL | Before annual expiration |

## Resilience and recovery

| Control intent | Status | Implementation and evidence | Review |
| --- | --- | --- | --- |
| Version and roll back application code | Implemented | Git history, immutable Worker versions, tagged deployments, and 100% promotions support controlled rollback | Every release |
| Back up recoverable state | Configured externally | Source and generated public content are versioned; R2, D1, Durable Object, and external provider data follow service-specific recovery plans | Semiannual |
| Exercise restoration | Periodic review | The maintenance plan requires an annual backup/restore exercise | Annually |
| Separate automated publication from approval | Implemented | Financial publication uses a protected environment and creates a reviewed pull request rather than directly publishing | Every financial release |
| Avoid single-point release paths | Periodic review | Automated GitHub releases are primary; documented manual recovery and rollback procedures remain in the private operations repository | Semiannual |

## AWS-only controls

Controls for EC2, ECS, EKS, RDS, VPC, ECR, S3, Lambda, API Gateway, CloudFront,
Route 53, and IAM are not directly evaluated because those AWS resources do
not exist here. Re-map applicable control intent to the Cloudflare or GitHub
equivalent above rather than enabling an AWS-only finding.

## Review schedule

- **Each release:** tests, dry runs, staging smoke tests, production approval,
  rollback version, and deployed readiness checks.
- **Monthly:** alerts, SLO history, dependency/security alerts, DNS/email and
  certificate status, and privileged-change audit.
- **Quarterly:** WAF, MFA, secret-scanning status, log retention, access model,
  and incident contacts.
- **Semiannually:** Cloudflare/GitHub token scopes, service secrets, external
  integrations, private operations runbooks, and data inventory.
- **Annually:** restore exercise and `security.txt` expiration review.
