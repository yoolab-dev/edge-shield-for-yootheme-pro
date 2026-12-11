# Edge Shield

Cloudflare WAF custom rules and rate limiting rules for YOOtheme Pro sites (WordPress and
Joomla). Not a CMS plugin: a ruleset file plus this guide. Route map and plan limits:
research note in the parent workspace (`docs/research/2026-12-11-edge-shield.md`).

Status: **tested on a live Cloudflare zone (Free plan) on 2026-12-11.** WordPress 18/18 and
Joomla 13/13 cases of `tests/live-check.sh` passed; the Free search rate limit let 42 of 80
burst requests through and answered 429 to the rest. Pro/Business rate limits were only
validated by the API dry run (a Free zone refuses their period/timeout).

## What it protects

YOOtheme exposes very few public routes. Everything else needs an editor login and is
already rejected by PHP; these rules reject it at the edge so PHP never boots.

| Ref | CMS | Plan | Does |
|---|---|---|---|
| `yts_wp_image_nocache_anon` | WP | Free | Blocks anonymous `cache=false` image URLs (only the customizer emits them; a replay re-renders the image on every hit) |
| `yts_wp_private_routes_anon` | WP | Free | Blocks anonymous `?yootheme=<route>` calls except `cache*` and the newsletter |
| `yts_j_private_routes_anon` | Joomla | Free | Same for `option=com_ajax&p=<route>` and the SEF form `/component/ajax?p=<route>` |
| `yts_j_search_rl` | Joomla | Free | Rate-limits the Smart Search path (live search posts there on every keystroke) |
| `yts_wp_newsletter_rl` / `yts_j_newsletter_rl` | both | Pro | Rate-limits the newsletter subscribe route (public, no captcha) |
| `yts_wp_live_search_rl` | WP | Business | Rate-limits `POST /` (WordPress live search) |

### Why some rules need a higher plan

- Free rate limiting can only match the **URL path**. WordPress live search posts to `/`
  and the newsletter route lives in the query string, so neither can be told apart on Free.
- Matching the request **method** in a rate limit needs Business; matching the **body**
  (where `live-search=true` travels) needs Enterprise.

### Joomla: why there is no image rule

Joomla sets the `joomla_user_state=logged_in` cookie only for a **site** login, not an
administrator login. The YOOtheme customizer preview runs on the site side with only the
admin session, and every processed image in it carries `cache=false`.

Tested 2026-12-11 on Joomla 6.2.2 + YOOtheme 5.0.56 with `tests/joomla-customizer-probe.mjs`
(admin login only, customizer opened, a resized logo set in the preview without saving):

- a `cache=false` image rule blocked the preview logo (it stopped loading), so Joomla ships
  **without** that rule;
- `yts_j_private_routes_anon`, enforced, matched nothing while loading the customizer,
  changing the preview, and editing + saving an article with the builder (`SCENARIO=builder`:
  save returned 200 and the database held the new value). The module builder passed
  the same test (`SCENARIO=module`: save via `p=module` returned 200, value persisted). It is on
  by default.

## Apply with OpenTofu / Terraform

```bash
cd tofu
export CLOUDFLARE_API_TOKEN=...   # token scoped to the zone: Zone WAF Edit
tofu init
tofu plan  -var zone_id=<ZONE_ID> -var cms=wordpress -var plan=free
tofu apply -var zone_id=<ZONE_ID> -var cms=wordpress -var plan=free
```

Joomla: add `-var search_path=/your-search-menu-item`.

**Warning:** a zone has one entry-point ruleset per phase. Applying replaces all existing
custom rules and rate limiting rules on the zone. Copy any rules you already have into the
JSON first.

## Apply by hand (dashboard)

Security → WAF → Custom rules / Rate limiting rules → Create rule → Edit expression, and
paste `expression` from `rules/<cms>.json`. Use the action shown there.

## Checks

```bash
jq empty rules/*.json
python3 -I scripts/check_rules.py rules   # plan caps, Free rate-limit fields, regex/body use
tofu fmt -check tofu
(cd tofu && tofu init && tofu validate)    # provider pinned to 5.29.0, lockfile committed
echo '{ for k, v in local.selected : k => [for r in v : r.ref] }' \
  | (cd tofu && tofu console -var zone_id=x -var cms=wordpress -var plan=pro)  # rules picked per plan
```

Customizer probe (needs the local Joomla sandbox on :8090 and Chrome):

```bash
ENFORCE=1 RULES=private PW_MODULES=~/.claude/node_modules node tests/joomla-customizer-probe.mjs
# builder flow: WRITES to the article in ARTICLE (default 16); use a test article
SCENARIO=builder ARTICLE=16 ENFORCE=1 RULES=private PW_MODULES=~/.claude/node_modules node tests/joomla-customizer-probe.mjs
# module builder flow: WRITES to the builder module titled MODULE (published in a position)
SCENARIO=module MODULE="Edge Shield Probe Module" ENFORCE=1 RULES=private PW_MODULES=~/.claude/node_modules node tests/joomla-customizer-probe.mjs
```

Live check against a zone, one CMS at a time (the zone holds one ruleset per phase):

```bash
tests/live-check.sh wordpress https://wp.example.com   # BLOCK = Cloudflare block page
tests/live-check.sh joomla    https://j.example.com
```

`tofu plan` also sends each ruleset to Cloudflare as a dry run, which catches expression
syntax errors and plan entitlements (rule count, period, timeout) before anything is applied.

Passed 2026-12-11 (OpenTofu, provider 5.29.0). Not covered yet: `tofu plan`/`apply` against
a live zone, and a test of each rule on a real YOOtheme site, including the customizer.

## License

Independent project, not affiliated with or endorsed by YOOtheme or Cloudflare. YOOtheme
and YOOtheme Pro are trademarks of YOOtheme GmbH.


MIT, see [LICENSE](LICENSE). Security reports: [SECURITY.md](SECURITY.md).
