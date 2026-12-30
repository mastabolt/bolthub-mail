#!/bin/sh
# Isolated, disposable PostgreSQL fixture. Never run with a production database.
set -eu
tmp="$(mktemp -d)"
pgbin="$(dirname "$(find /usr/bin /usr/libexec -name initdb -type f 2>/dev/null | head -n 1)")"
test -x "$pgbin/initdb"
chown postgres:postgres "$tmp"
cleanup() {
  su -s /bin/sh postgres -c "'$pgbin/pg_ctl' -D '$tmp/db' -m immediate -w stop" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
su -s /bin/sh postgres -c "'$pgbin/initdb' -D '$tmp/db' -A trust --no-locale" >/dev/null
su -s /bin/sh postgres -c "'$pgbin/pg_ctl' -D '$tmp/db' -o '-h 127.0.0.1 -p 55432 -k $tmp' -w start" >/dev/null
"$pgbin/createdb" -h 127.0.0.1 -p 55432 -U postgres bolthub_regression
export DATABASE_URL=postgres://postgres@127.0.0.1:55432/bolthub_regression
export DATA_DIR="$tmp/app-data"
export MIGRATIONS_DIR=/app/drizzle
unset BOLTHUB_DISPATCH_SSO_SECRET
echo '[regression] Applying production migrations to fixture database'
pnpm db:migrate
node --require ./scripts/regression-server-only.cjs --import tsx scripts/predeploy-regression.ts
pnpm exec vitest run src/server/conversations/discussion-note.test.ts src/lib/inbox/pdf-preview.test.ts src/lib/inbox/drive-share-compose.test.ts src/lib/inbox/row-touch-gesture.test.ts src/lib/inbox/chat-moderation.test.ts
echo '[regression] All required checks passed'
