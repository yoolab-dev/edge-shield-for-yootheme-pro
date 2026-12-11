#!/usr/bin/env bash
# Live check of the Edge Shield rules on a real Cloudflare zone.
# Usage: tests/live-check.sh wordpress https://wp.example.com
#        tests/live-check.sh joomla    https://j.example.com
# Each case: expected verdict (BLOCK = Cloudflare WAF block page, PASS = anything else).
# Prints one line per case and exits 1 if any verdict differs.
set -euo pipefail

cms="${1:?cms: wordpress|joomla}"
base="${2:?base url}"
fail=0

check() { # expect path [cookie]
  local expect="$1" path="$2" cookie="${3:-}" body code verdict
  local -a args=(-sS --max-time 20 -o /tmp/edge-shield-body.$$ -w '%{http_code}')
  [[ -n "$cookie" ]] && args+=(-H "Cookie: $cookie")
  code="$(curl "${args[@]}" "$base$path" || echo 000)"
  body="$(cat /tmp/edge-shield-body.$$ 2>/dev/null || true)"
  if [[ "$code" == 403 && "$body" == *"been blocked"* ]]; then verdict=BLOCK; else verdict=PASS; fi
  local mark=ok; [[ "$verdict" != "$expect" ]] && { mark=FAIL; fail=1; }
  printf '%-4s %-5s want=%-5s http=%s %s%s\n' "$mark" "$verdict" "$expect" "$code" "$path" "${cookie:+  [cookie]}"
}

if [[ "$cms" == wordpress ]]; then
  login='wordpress_logged_in_0123abcd=x'
  check PASS  '/'
  check BLOCK '/?yootheme=builder/library'
  check BLOCK '/?yootheme=builder%2Flibrary'
  check PASS  '/?yootheme=builder/library' "$login"
  check BLOCK '/wp-admin/admin-ajax.php?action=yootheme&yootheme=builder/library'
  check PASS  '/?yootheme=theme/newsletter/subscribe'
  check PASS  '/wp-admin/admin-ajax.php?action=yootheme&yootheme=theme/newsletter/subscribe'
  check PASS  '/?yootheme=cache/ab/x.png&src=x.png&hash=1'
  check BLOCK '/?yootheme=cache/ab/x.png&src=x.png&cache=false&hash=1'
  check PASS  '/?yootheme=cache/ab/x.png&src=x.png&cache=false&hash=1' "$login"
  check BLOCK '/wp-content/uploads/yootheme/cache/ab/x.png?src=x.png&cache=false&hash=1'
  check PASS  '/wp-content/uploads/yootheme/cache/ab/x.png?src=x.png&hash=1'
  check PASS  '/?s=hello'
  check BLOCK '/?yootheme=builder/library&yootheme=cache'
  check BLOCK '/?yootheme=cache&yootheme=builder/library'
  check BLOCK '/?yootheme[]=builder/library'
  check BLOCK '/?yootheme%5B%5D=builder/library'
  check BLOCK '/index.php?yootheme=builder/library'
else
  login='joomla_user_state=logged_in'
  check PASS  '/'
  check BLOCK '/index.php?option=com_ajax&p=builder/library'
  check BLOCK '/index.php/component/ajax?p=builder/library'
  check BLOCK '/index.php?option=com_ajax&p=builder%2Flibrary'
  check PASS  '/index.php?option=com_ajax&p=builder/library' "$login"
  check PASS  '/index.php?option=com_ajax&p=theme/newsletter/subscribe'
  check PASS  '/index.php/component/ajax?p=cache/ab/x.png&src=x.png&cache=false&hash=1'
  check PASS  '/index.php?option=com_ajax&plugin=foo&format=json'
  check PASS  '/administrator/index.php?option=com_ajax&p=customizer'
  check BLOCK '/index.php?option=com_ajax&p=builder/library&p=cache'
  check BLOCK '/index.php?option=com_ajax&p=cache&p=builder/library'
  check BLOCK '/index.php?option=com_ajax&p[]=builder/library'
  check PASS  '/index.php?option=com_ajax&p=cache/ab/x.png&src=x.png&hash=1'
fi
rm -f /tmp/edge-shield-body.$$
exit "$fail"
