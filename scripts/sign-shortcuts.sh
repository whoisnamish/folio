#!/bin/bash
# Signs Folio's ready-made shortcuts on a Mac (signed in to iCloud) so any iPhone can add them.
# Run from the repo:  bash scripts/sign-shortcuts.sh   then commit and push public/shortcuts/.
set -euo pipefail
cd "$(dirname "$0")/.."
for name in "Folio Bank SMS" "Folio Apple Wallet"; do
  shortcuts sign --mode anyone --input "public/shortcuts/unsigned/$name.shortcut" --output "public/shortcuts/$name.shortcut"
  echo "signed public/shortcuts/$name.shortcut"
done
