#!/usr/bin/env bash
# Link an old CV path to the private source or the public projection.
# Never prints file contents. Fully revertable.
#
# Trust model: a trusted-local operator tool. It links or restores only the
# paths the operator passes, plus KANITHANJ_CV_SOURCE / KANITHANJ_CV_PUBLIC.
# Paths are normalised with Python abspath; a final symlink on the old path
# is not followed, so revert can restore it. This script does not sandbox
# ".." and must not be given untrusted path arguments.
#
# If the old path is a regular file, it is moved to <path>.pre-single-source
# the first time. If the old path is already a symlink, the previous link is
# copied to that backup (only when the backup does not already exist) so a
# later revert still restores the earlier target. Re-running link never
# overwrites an existing backup.
set -euo pipefail

usage() {
  echo "usage: link-cv-paths.sh link <old-path> source|public" >&2
  echo "       link-cv-paths.sh revert <old-path>" >&2
  echo "Set KANITHANJ_CV_SOURCE to the private JSON path." >&2
  echo "Set KANITHANJ_CV_PUBLIC to the public projection when linking public." >&2
  exit 2
}

# Absolute path, but do not follow a final symlink. Revert needs the link itself,
# not the file it points at.
abspath_nofollow() {
  python3 -c 'import os,sys; print(os.path.abspath(sys.argv[1]))' "$1"
}

target_of() {
  case "$1" in
    source)
      test -n "${KANITHANJ_CV_SOURCE:-}" || { echo "KANITHANJ_CV_SOURCE is not set" >&2; exit 2; }
      printf '%s\n' "$KANITHANJ_CV_SOURCE"
      ;;
    public)
      test -n "${KANITHANJ_CV_PUBLIC:-}" || { echo "KANITHANJ_CV_PUBLIC is not set" >&2; exit 2; }
      printf '%s\n' "$KANITHANJ_CV_PUBLIC"
      ;;
    *) usage ;;
  esac
}

cmd="${1:-}"
old="${2:-}"
kind="${3:-}"
test -n "$cmd" && test -n "$old" || usage
old="$(abspath_nofollow "$old")"
bak="${old}.pre-single-source"

case "$cmd" in
  link)
    test -n "$kind" || usage
    dest="$(target_of "$kind")"
    dest="$(abspath_nofollow "$dest")"
    test -e "$dest" || { echo "target does not exist" >&2; exit 1; }
    mkdir -p "$(dirname "$old")"
    if [ -e "$old" ] && [ ! -L "$old" ]; then
      if [ -e "$bak" ] || [ -L "$bak" ]; then
        rm -f "$old"
      else
        mv "$old" "$bak"
      fi
    elif [ -L "$old" ]; then
      if [ ! -e "$bak" ] && [ ! -L "$bak" ]; then
        cp -P "$old" "$bak"
      fi
      rm "$old"
    fi
    ln -s "$dest" "$old"
    echo "linked $old -> $dest"
    ;;
  revert)
    if [ -L "$old" ]; then
      rm "$old"
    fi
    if [ -e "$bak" ] || [ -L "$bak" ]; then
      mv "$bak" "$old"
      echo "restored $old"
    else
      echo "link removed; no backup at $bak"
    fi
    ;;
  *) usage ;;
esac
