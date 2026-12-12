#!/usr/bin/env bash
set -euo pipefail

root="$1"
unresolved="$2"
cd "$root"
: >"$unresolved"

describe_file() {
  printf '%s file %s %s\n' "$1" "$(stat -L -c %a "$1")" "$(sed "s#$root#<home>#g" "$1" | sha256sum | cut -c1-16)"
}

find . \( -type f -o -type l \) -printf '%P\n' | LC_ALL=C sort | while IFS= read -r path; do
  case "$path" in
    *'##'*) continue ;;
    .ssh/config) continue ;;
  esac
  [ -L "$path" ] || { describe_file "$path"; continue; }
  [ -e "$path" ] || { echo "$path" >>"$unresolved"; continue; }
  target=$(readlink "$path")
  case "$target" in
    *'##'*) describe_file "$path" ;;
    *) printf '%s link %s\n' "$path" "${target/#$root/<home>}" ;;
  esac
done
