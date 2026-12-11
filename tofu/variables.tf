variable "zone_id" {
  type        = string
  description = "Cloudflare zone ID."
}

variable "cms" {
  type        = string
  description = "wordpress or joomla."
  validation {
    condition     = contains(["wordpress", "joomla"], var.cms)
    error_message = "cms must be wordpress or joomla."
  }
}

variable "plan" {
  type        = string
  default     = "free"
  description = "Zone plan: free, pro, business or enterprise. Rules needing a higher plan are skipped."
  validation {
    condition     = contains(["free", "pro", "business", "enterprise"], var.plan)
    error_message = "plan must be free, pro, business or enterprise."
  }
}

variable "search_path" {
  type        = string
  default     = "/search"
  description = "Joomla only: path of the Smart Search menu item the YOOtheme search form posts to."
  validation {
    condition     = can(regex("^/[A-Za-z0-9/_.-]*$", var.search_path))
    error_message = "search_path must be a plain path starting with /."
  }
}

variable "disabled_refs" {
  type        = list(string)
  default     = []
  description = "Rule refs to skip."
}

variable "enabled_refs" {
  type        = list(string)
  default     = []
  description = "Rule refs that are disabled by default but should be applied (after testing)."
}
