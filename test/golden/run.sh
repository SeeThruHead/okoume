#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo_root="$(cd "$here/../.." && pwd)"
work="$(cd "$here" && pwd -P)/work/$(date +%Y%m%d-%H%M%S)"
oku="${OKU:-bun $repo_root/src/cli/main.ts}"

profiles="$here/profiles.txt"
selected="${*:-sthdev}"

mkdir -p "$work"
ln -sfn "$work" "$here/work/latest"
dotfiles="${OKOUME_DOTFILES:-$HOME/.local/share/yadm/repo.git}"
git clone -q "$dotfiles" "$work/repo"

mapfile -t machine_flags < <(awk '!/^#/ && NF { print "--machine"; print $1 "=" $2 ":" $3 }' "$profiles")
$oku import yadm "$work/repo" --out "$work/layers" "${machine_flags[@]}" >"$work/import.log"

absent_overlays() {
  find "$work/repo/.agents/overlays" -mindepth 1 -maxdepth 1 -printf '%f\n' |
    rg -vx "$(tr , '|' <<<"$1")" |
    sed 's#^#^\\.agents/overlays/#; s#$#/#' |
    paste -sd'|'
}

compare_profile() {
  local name="$1" classes="$2" os="$3" hostname="$4" user="$5"
  local profile="$work/$name"
  mkdir -p "$profile/oku-home"
  local present="$classes"
  [ "$os" = Darwin ] && present="$classes,macos"
  bash "$here/yadm-home.sh" "$profile" "$classes" "$os" "$hostname" "$user" >"$profile/yadm.log" 2>&1
  $oku apply --source "$work/layers" --machine "$name" --home "$profile/oku-home" \
    --journal "$profile/journal.json" --hostname "$hostname" --user "$user" --os "$os" >"$profile/oku.log"
  bash "$here/snapshot.sh" "$profile/yadm-home" "$profile/yadm-unresolved.txt" |
    { rg -v "$(absent_overlays "$present")" || true; } >"$profile/yadm.txt"
  bash "$here/snapshot.sh" "$profile/oku-home" "$profile/oku-unresolved.txt" >"$profile/oku.txt"
  $oku plan --check --source "$work/layers" --machine "$name" --home "$profile/oku-home" \
    --journal "$profile/journal.json" --hostname "$hostname" --user "$user" --os "$os" >"$profile/replan.log" 2>&1 || {
    echo "$name: a second plan after apply still has changes, see $profile/replan.log"
    return 1
  }
  diff "$profile/yadm.txt" "$profile/oku.txt" >"$profile/diff.txt" && {
    echo "$name: identical, $(wc -l <"$profile/oku.txt") paths ($(wc -l <"$profile/oku-unresolved.txt") links to paths missing on this machine left out)"
    return 0
  }
  echo "$name: $(rg -c '^[<>]' "$profile/diff.txt") differing lines, see $profile/diff.txt"
  return 1
}

failures=0
while read -r name classes os hostname user; do
  [[ -z "$name" || "$name" == \#* ]] && continue
  [[ " $selected " == *" $name "* ]] || continue
  compare_profile "$name" "$classes" "$os" "$hostname" "$user" || failures=$((failures + 1))
done <"$profiles"

exit "$failures"
