#!/usr/bin/env bash
# [ORCHESTRATOR_EXCEPTION] trial overlay graduation installer — Change-4
#
# Copies the four wrapper hooks into the real .husky/ directory of
# axhy-cognitive-system, creating .husky if missing. Idempotent: re-running
# is safe and only updates files whose content has changed.
#
# What it does:
#   1. Ensures husky directory exists (creates .husky/ + _/ skeleton if missing)
#   2. Copies pre-commit, commit-msg, pre-push, post-commit wrappers
#   3. chmod +x on each
#   4. Reports installed / unchanged
#
# What it does NOT do:
#   - Modify the source wrappers
#   - Modify package.json (manual step if "prepare": "husky" not present)
#   - Run pnpm install
#
# Usage:
#   bash _trial/change-4-self-protection-git-hooks/install.sh
#   bash _trial/change-4-self-protection-git-hooks/install.sh --dry-run

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
SRC_HOOKS="$SCRIPT_DIR/hooks"
DEST_HUSKY="$REPO_ROOT/.husky"

DRY_RUN=0
if [ "${1:-}" = "--dry-run" ]; then
  DRY_RUN=1
fi

log() { echo "[install] $1"; }

# 1. Ensure .husky/ exists.
if [ ! -d "$DEST_HUSKY" ]; then
  if [ "$DRY_RUN" = "1" ]; then
    log "DRY-RUN: would create $DEST_HUSKY"
  else
    mkdir -p "$DEST_HUSKY/_"
    log "Created $DEST_HUSKY"
  fi
else
  log ".husky/ already exists"
fi

# 2. Copy each hook only if content differs (idempotency).
HOOKS="pre-commit commit-msg pre-push post-commit"
INSTALLED=0
UNCHANGED=0

for h in $HOOKS; do
  src="$SRC_HOOKS/$h"
  dest="$DEST_HUSKY/$h"

  if [ ! -f "$src" ]; then
    log "SKIP: source $src missing"
    continue
  fi

  if [ -f "$dest" ] && cmp -s "$src" "$dest"; then
    log "unchanged: $h"
    UNCHANGED=$((UNCHANGED + 1))
    continue
  fi

  if [ "$DRY_RUN" = "1" ]; then
    log "DRY-RUN: would install $h"
  else
    cp "$src" "$dest"
    chmod +x "$dest"
    log "installed: $h"
    INSTALLED=$((INSTALLED + 1))
  fi
done

log "Summary: installed=$INSTALLED unchanged=$UNCHANGED dry_run=$DRY_RUN"

if [ "$DRY_RUN" = "0" ] && [ "$INSTALLED" -gt 0 ]; then
  log "Next: ensure package.json has 'prepare: husky' and run pnpm install"
fi
