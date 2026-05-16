#!/usr/bin/env bash
# PostToolUse hook — fires after every Agent tool call.
#
# Reads the current git working tree, maps changed files to the README Routing
# Table defined in CLAUDE.md, and injects an additionalContext reminder into
# the model if any required READMEs have not been updated yet.
#
# Compatible with Bash 3 (macOS default) — no associative arrays used.
# Output format: JSON with hookSpecificOutput.additionalContext (PostToolUse).
# Exits silently (0) when no READMEs are missing.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# README Routing Table — mirrors CLAUDE.md exactly.
# Format: "path_prefix|readme_path"  (both relative to repo root)
ROUTES=(
  "app/|README.md"
  "microservices/|microservices/README.md"
  "terraform/modules/dynamodb/|terraform/modules/dynamodb/README.md"
  "terraform/modules/cognito/|terraform/modules/cognito/README.md"
  "terraform/modules/apigateway/|terraform/modules/apigateway/README.md"
  "terraform/modules/media_storage/|terraform/modules/media_storage/README.md"
  "terraform/modules/microservices/|microservices/README.md"
  "terraform/environments/|terraform/README.md"
  "scripts/|terraform/README.md"
  "e2e/|README.md"
)

# Collect all changed files (staged + unstaged); strip the two-char status prefix.
CHANGED_FILES=$(cd "$REPO_ROOT" && git status --porcelain 2>/dev/null | awk '{print $NF}' || true)

[[ -z "$CHANGED_FILES" ]] && exit 0

# Build two newline-delimited lists using plain string ops (Bash 3 safe).
READMES_NEEDED=""
READMES_CHANGED=""

while IFS= read -r file; do
  [[ -z "$file" ]] && continue
  for route in "${ROUTES[@]}"; do
    prefix="${route%%|*}"
    readme="${route##*|}"
    # File falls under a routed prefix → that README is needed.
    case "$file" in
      ${prefix}*)
        if ! echo "$READMES_NEEDED" | grep -qxF "$readme"; then
          READMES_NEEDED="${READMES_NEEDED}${readme}"$'\n'
        fi
        ;;
    esac
    # File IS a README → mark it as already changed.
    if [[ "$file" == "$readme" ]]; then
      if ! echo "$READMES_CHANGED" | grep -qxF "$readme"; then
        READMES_CHANGED="${READMES_CHANGED}${readme}"$'\n'
      fi
    fi
  done
done <<< "$CHANGED_FILES"

[[ -z "$READMES_NEEDED" ]] && exit 0

# Find READMEs needed but not yet changed.
MISSING=""
while IFS= read -r readme; do
  [[ -z "$readme" ]] && continue
  if ! echo "$READMES_CHANGED" | grep -qxF "$readme"; then
    MISSING="${MISSING}\\n  - ${readme}"
  fi
done <<< "$READMES_NEEDED"

if [[ -n "$MISSING" ]]; then
  printf '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"README UPDATE REQUIRED — the following READMEs map to changed paths but have not been updated:%s\\n\\nUpdate these before declaring the task complete (CLAUDE.md completion checklist item 7)."}}\n' "$MISSING"
fi
