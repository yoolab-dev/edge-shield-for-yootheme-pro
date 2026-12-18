# Edge Shield: Cloudflare WAF custom rules + rate limiting rules for YOOtheme Pro sites.
# Rules live in ../rules/<cms>.json; this module filters them by plan and applies them.
#
# WARNING: a zone has ONE entry-point ruleset per phase. Applying this module replaces
# every existing custom rule / rate limiting rule in the zone. Import existing rules
# into ../rules or a local copy first.

terraform {
  required_version = ">= 1.6"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "5.30.0" # exact pin; bump only to releases >= 7 days old
    }
  }
}

locals {
  plan_rank = { free = 0, pro = 1, business = 2, enterprise = 3 }

  raw = jsondecode(replace(
    file("${path.module}/../rules/${var.cms}.json"),
    "__SEARCH_PATH__", var.search_path,
  ))

  selected = {
    for kind in ["custom", "ratelimit"] : kind => [
      for r in local.raw[kind] : r
      if local.plan_rank[r.min_plan] <= local.plan_rank[var.plan]
      && !contains(var.disabled_refs, r.ref)
      && (try(r.enabled, true) || contains(var.enabled_refs, r.ref))
    ]
  }
}

resource "cloudflare_ruleset" "custom" {
  count = length(local.selected.custom) > 0 ? 1 : 0

  zone_id     = var.zone_id
  name        = "default"
  description = "Edge Shield custom rules (YOOtheme ${var.cms})"
  kind        = "zone"
  phase       = "http_request_firewall_custom"

  rules = [for r in local.selected.custom : {
    ref         = r.ref
    description = r.description
    expression  = r.expression
    action      = r.action
    enabled     = true
  }]
}

resource "cloudflare_ruleset" "ratelimit" {
  count = length(local.selected.ratelimit) > 0 ? 1 : 0

  zone_id     = var.zone_id
  name        = "default"
  description = "Edge Shield rate limiting rules (YOOtheme ${var.cms})"
  kind        = "zone"
  phase       = "http_ratelimit"

  rules = [for r in local.selected.ratelimit : {
    ref         = r.ref
    description = r.description
    expression  = r.expression
    action      = r.action
    enabled     = true
    ratelimit = {
      characteristics     = ["cf.colo.id", "ip.src"]
      period              = var.plan == "free" ? 10 : r.ratelimit.period
      requests_per_period = r.ratelimit.requests_per_period
      mitigation_timeout  = var.plan == "free" ? 10 : r.ratelimit.mitigation_timeout
    }
  }]
}

output "applied_refs" {
  value = { for k, v in local.selected : k => [for r in v : r.ref] }
}
