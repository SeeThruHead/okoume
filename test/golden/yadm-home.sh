#!/usr/bin/env bash
set -euo pipefail

work="$1"
classes="$2"
os="$3"
hostname="$4"
user="$5"

fake="$work/yadm-home"
yadm_dir="$work/yadm-dir"
yadm_data="$work/yadm-data"
yadm_bin="${YADM_BIN:-$HOME/.local/bin/yadm}"

mkdir -p "$fake" "$yadm_dir" "$yadm_data"
git clone -q --bare "${OKOUME_DOTFILES:-$HOME/.local/share/yadm/repo.git}" "$yadm_data/repo.git"
git --git-dir="$yadm_data/repo.git" config core.bare false
git --git-dir="$yadm_data/repo.git" config core.worktree "$fake"
git --git-dir="$yadm_data/repo.git" --work-tree="$fake" checkout -q -f HEAD -- .

yadm_cmd=(env HOME="$fake" "$yadm_bin" -Y "$yadm_dir" --yadm-data "$yadm_data")
IFS=, read -ra class_list <<<"$classes"
printf '%s\n' "${class_list[@]}" | while read -r class; do "${yadm_cmd[@]}" config --add local.class "$class"; done
"${yadm_cmd[@]}" config local.os "$os"
"${yadm_cmd[@]}" config local.hostname "$hostname"
"${yadm_cmd[@]}" config local.user "$user"

shim="$work/yadm-shim"
mkdir -p "$shim"
printf '#!/bin/sh\nexec env HOME=%q %q -Y %q --yadm-data %q "$@"\n' "$fake" "$yadm_bin" "$yadm_dir" "$yadm_data" >"$shim/yadm"
chmod 755 "$shim/yadm"

rm -f "$fake"/.agents/rules/*.md
"${yadm_cmd[@]}" alt >/dev/null
env HOME="$fake" PATH="$shim:$PATH" sh "$fake/.agents/utils/assemble.sh"
env HOME="$fake" PATH="$shim:$PATH" sh "$fake/.config/yadm/merge-settings.sh"
