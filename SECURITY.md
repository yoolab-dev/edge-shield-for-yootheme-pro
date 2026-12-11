# Security policy

Please report vulnerabilities **privately**, never in a public issue.

- Use the repository's private vulnerability reporting ("Security" tab → "Report a
  vulnerability") once the repository is published.
- Include the rule `ref`, the CMS (WordPress / Joomla), the YOOtheme Pro version and the
  request that slips past a rule (or is wrongly blocked).

You will get an acknowledgement within 7 days. Fixes are released as patch versions and credited
unless you ask otherwise.

## Scope notes

- These rules shed load at the edge; they are **not** the authentication layer. YOOtheme still
  rejects unauthenticated calls at the origin. A rule bypass that still ends in an origin 401/403
  is a robustness bug, not a vulnerability, and can be reported publicly.
- Cookie checks only test for the presence of a login cookie, which anyone can forge. That is by
  design: a forged cookie only gets the request as far as the origin, which then rejects it.
- Vulnerabilities in YOOtheme Pro itself belong to YOOtheme, not to this repository: report them
  to YOOtheme privately.
