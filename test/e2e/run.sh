#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd -P)"
repo_root="$(cd "$here/../.." && pwd)"
work="$here/work/$(date +%Y%m%d-%H%M%S)"
oku="${OKU:-bun $repo_root/src/cli/main.ts}"
dotfiles="$work/dotfiles"

mkdir -p "$dotfiles/.config" "$dotfiles/.agents/overlays/work"

printf 'export EDITOR=nvim\n' >"$dotfiles/.zshrc"
printf 'theme = light\n' >"$dotfiles/.config/app.conf##default"
printf 'theme = dark\n' >"$dotfiles/.config/app.conf##class.work"
printf 'work only\n' >"$dotfiles/.agents/overlays/work/notes.md"
printf '[core]\n' >"$dotfiles/.gitconfig.base"
cat >"$dotfiles/.gitconfig##template" <<'EOF'
{% include ".gitconfig.base" %}
  excludesfile = {{ env.HOME }}/.gitignore
{% if yadm.class == "work" %}
[user]
  email = me@work.example
{% endif %}
EOF

git -C "$dotfiles" init -q
git -C "$dotfiles" add -A
git -C "$dotfiles" -c user.email=e2e@okoume -c user.name=e2e commit -q -m fixture

$oku import yadm "$dotfiles" --out "$work/layers" --machine home=home:Linux --machine work=work:Darwin >"$work/import.log"

failures=0

expect_file() {
  local home="$1" path="$2" expected="$3"
  [ "$(cat "$home/$path" 2>/dev/null)" = "$expected" ] && return 0
  printf 'FAIL %s: expected %q, got %q\n' "$path" "$expected" "$(cat "$home/$path" 2>/dev/null)"
  failures=$((failures + 1))
}

expect_missing() {
  local home="$1" path="$2"
  [ ! -e "$home/$path" ] && return 0
  printf 'FAIL %s should not exist\n' "$path"
  failures=$((failures + 1))
}

machine() {
  local name="$1" os="$2"
  printf '%s\n' --source "$work/layers" --machine "$name" --home "$work/$name-home" \
    --journal "$work/$name-journal.json" --hostname "$name" --user e2e --os "$os"
}

mapfile -t home_flags < <(machine home Linux)
mapfile -t work_flags < <(machine work Darwin)
mkdir -p "$work/home-home" "$work/work-home"

$oku apply "${home_flags[@]}" >"$work/home-apply.log"
expect_file "$work/home-home" .zshrc 'export EDITOR=nvim'
expect_file "$work/home-home" .config/app.conf 'theme = light'
expect_file "$work/home-home" .gitconfig "$(printf '[core]\n  excludesfile = %s/.gitignore' "$work/home-home")"
expect_missing "$work/home-home" .agents/overlays/work/notes.md

$oku plan --check "${home_flags[@]}" >"$work/home-replan.log" 2>&1 || {
  echo "FAIL a second plan after apply has changes"
  failures=$((failures + 1))
}

printf 'edited by hand\n' >>"$work/home-home/.zshrc"
$oku apply "${home_flags[@]}" >"$work/home-reapply.log"
grep -q 'drift   .zshrc: changed since okoume wrote it' "$work/home-reapply.log" || {
  echo "FAIL a hand edit was not reported as drift"
  failures=$((failures + 1))
}
expect_file "$work/home-home" .zshrc "$(printf 'export EDITOR=nvim\nedited by hand')"

$oku apply "${work_flags[@]}" >"$work/work-apply.log"
expect_file "$work/work-home" .config/app.conf 'theme = dark'
expect_file "$work/work-home" .agents/overlays/work/notes.md 'work only'
expect_file "$work/work-home" .gitconfig "$(printf '[core]\n  excludesfile = %s/.gitignore\n[user]\n  email = me@work.example' "$work/work-home")"

[ "$failures" -eq 0 ] && echo "e2e: import, apply, re-plan, drift and per-machine layers all behave"
exit "$failures"
