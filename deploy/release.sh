#!/bin/sh
# Build the intake locally, upload it to a new release directory, switch the "current" symlink atomically.
# Dry run by default: builds and stages locally, prints what it would send, contacts nothing.
set -eu

usage() {
	cat <<'USAGE'
usage: deploy/release.sh [--go] [--restart] [--keep N] HOST REMOTE_PATH
       deploy/release.sh --rollback [--go] [--restart] HOST REMOTE_PATH
  HOST         ssh target, for example deploy@server.example (never contacted without --go)
  REMOTE_PATH  absolute directory on the server, for example /opt/sessiondoctor-intake
  --go         actually transmit and switch; without it nothing leaves this machine
  --restart    after the switch run: sudo -n systemctl restart sessiondoctor-intake (needs passwordless sudo for that command)
  --keep N     releases to keep (default 3, minimum 2)
  --rollback   point "current" at the release before the current one
Build values (environment): VITE_CONTACT_EMAIL (required), VITE_CALL_URL (optional; a placeholder shows without it),
  VITE_PACK (optional, default restaurant), VITE_BASE (default /interview/).
USAGE
}

die() {
	echo "error: $*" >&2
	exit 1
}

go=0
rollback=0
restart=0
keep=3
while [ $# -gt 0 ]; do
	case $1 in
		--go) go=1 ;;
		--rollback) rollback=1 ;;
		--restart) restart=1 ;;
		--keep) shift; [ $# -gt 0 ] || die "--keep needs a number"; keep=$1 ;;
		-h|--help) usage; exit 0 ;;
		-*) usage >&2; exit 2 ;;
		*) break ;;
	esac
	shift
done
[ $# -eq 2 ] || { usage >&2; exit 2; }
host=$1
rpath=$2
case $host in -*|*[!A-Za-z0-9._@:-]*) die "host may use only A-Z a-z 0-9 . _ @ : - and must not start with -" ;; esac
case $rpath in /*) ;; *) die "REMOTE_PATH must be absolute" ;; esac
case $rpath in *[!A-Za-z0-9._/-]*|*..*) die "REMOTE_PATH may use only A-Z a-z 0-9 . _ / - and no .." ;; esac
case $keep in ''|*[!0-9]*) die "--keep needs a number" ;; esac
[ "$keep" -ge 2 ] || die "--keep must be at least 2 so a rollback target exists"

# Print the command; run it only with --go.
act() {
	if [ "$go" -eq 1 ]; then
		"$@"
	else
		echo "DRY RUN would run: $*"
	fi
}

# Send a shell script to the server on stdin (no quoting through ssh). Shown, not sent, in a dry run.
remote() {
	if [ "$go" -eq 1 ]; then
		printf '%s\n' "$1" | ssh "$host" sh -s
	else
		echo "DRY RUN would run on $host:"
		printf '%s\n' "$1" | sed 's/^/    | /'
	fi
}

restart_cmd() {
	if [ "$restart" -eq 1 ]; then
		act ssh "$host" sudo -n systemctl restart sessiondoctor-intake
	else
		echo "next: ssh $host sudo systemctl restart sessiondoctor-intake   (the running process keeps the old release until restarted)"
	fi
}

done_note() {
	[ "$go" -eq 1 ] || echo "DRY RUN done; nothing was sent. Add --go to transmit."
}

if [ "$rollback" -eq 1 ]; then
	script="set -eu
cd '$rpath'
cur=\$(readlink current | sed 's#.*/##')
prev=\$(ls -1 releases | sort -r | awk -v c=\"\$cur\" 'f { print; exit } \$0 == c { f = 1 }')
[ -n \"\$prev\" ] || { echo 'no earlier release to roll back to' >&2; exit 1; }
ln -sfn \"releases/\$prev\" current.new
mv -T current.new current
echo \"rolled back from \$cur to \$prev\""
	remote "$script"
	restart_cmd
	done_note
	exit 0
fi

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)

[ -n "${VITE_CONTACT_EMAIL:-}" ] || die "set VITE_CONTACT_EMAIL (the consent text promises deletion through it)"
[ -n "${VITE_CALL_URL:-}" ] || echo "warning: VITE_CALL_URL is empty; the exit screen shows a visible placeholder instead of a booking link" >&2
base=${VITE_BASE:-/interview/}
command -v bun >/dev/null 2>&1 || die "bun is not installed"

echo "building (base $base)"
(cd "$root" && VITE_BASE="$base" bun run build)

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp -R "$root/dist" "$stage/dist"
cp "$root/package.json" "$root/bun.lock" "$root/server.ts" "$root/serve.ts" "$stage/"
(cd "$root/src" && find . -type f -name '*.ts' ! -name '*.test.ts' ! -path './scan/fixtures/*') | while read -r f; do
	mkdir -p "$stage/src/$(dirname "$f")"
	cp "$root/src/$f" "$stage/src/$f"
done
echo "installing production dependencies into the release (from bun.lock)"
(cd "$stage" && bun install --frozen-lockfile --production)
# A release must load before it is uploaded.
(cd "$stage" && bun --no-install -e 'await import("./server.ts"); console.log("release loads")')

rel=$(date -u +%Y%m%dT%H%M%SZ)
echo "staged release $rel: $(find "$stage" -type f | wc -l | tr -d ' ') files"

if [ "$go" -eq 1 ]; then
	command -v rsync >/dev/null 2>&1 || die "rsync is not installed"
	command -v ssh >/dev/null 2>&1 || die "ssh is not installed"
fi
act ssh "$host" "mkdir -p '$rpath/releases'"
act rsync -az --delete --chmod=D755,F644 -e ssh "$stage/" "$host:$rpath/releases/$rel/"
script="set -eu
cd '$rpath'
ln -sfn 'releases/$rel' current.new
mv -T current.new current
ls -1 releases | sort -r | tail -n +$((keep + 1)) | while read -r d; do rm -rf \"releases/\$d\"; done
echo \"current is now releases/$rel\""
remote "$script"
restart_cmd
done_note
