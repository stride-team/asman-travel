#!/usr/bin/env bash
# Runs against disposable databases and assets; does not reuse app secrets.
set -euo pipefail
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
work="$(mktemp -d "${TMPDIR:-/tmp}/asman-test.XXXXXXXX")"
out="${QA_OUT:-$root/tests/artifacts}"
mkdir -p "$out"
out="$(cd -- "$out" && pwd)"
db_started=0
api_pid=''
build_work=''
results=0

free_port() {
  node -e 'const server=require("node:net").createServer(); server.listen(0,"127.0.0.1",()=>{console.log(server.address().port);server.close()})'
}
stop_api() {
  if [[ -n "$api_pid" ]]; then
    kill -TERM "$api_pid" 2>/dev/null || true
    wait "$api_pid" 2>/dev/null || true
    api_pid=''
  fi
}
cleanup() {
  stop_api
  if [[ "$db_started" == 1 ]]; then
    "$pg_ctl" -D "$work/pg" -m fast -w stop >/dev/null 2>&1 || true
  fi
  if [[ -n "$build_work" ]]; then rm -rf -- "$build_work"; fi
  rm -rf -- "${work:?}"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [[ -n "${PG_BIN_DIR:-}" ]]; then
  pg_ctl="$PG_BIN_DIR/pg_ctl"
  initdb="$PG_BIN_DIR/initdb"
else
  pg_ctl="$(command -v pg_ctl || true)"
  initdb="$(command -v initdb || true)"
fi
if [[ "${QA_NO_DB_ONLY:-0}" != 1 ]] && [[ ! -x "$pg_ctl" || ! -x "$initdb" ]]; then
  echo 'PostgreSQL binaries not found. Set PG_BIN_DIR or use QA_NO_DB_ONLY=1.' >&2
  exit 2
fi

build_path="${QA_WEB_DIST:-}"
if [[ -z "$build_path" ]]; then
  # Astro renames assets, so keep the build output on the project filesystem.
  build_work="$(mktemp -d "$root/tests/.build.XXXXXXXX")"
  build_path="$build_work/dist"
  ASTRO_TELEMETRY_DISABLED=1 PREVIEW_MODE=true SITE_URL='' npm --prefix "$root/web" run build -- --outDir "$build_path"
fi
test -f "$build_path/index.html"
build_path="$(cd -- "$build_path" && pwd)"
if [[ -z "${QA_SERVER_BIN:-}" ]]; then
  (cd "$root/server" && "${GO_BIN:-go}" build -buildvcs=false -o "$work/asman" .)
fi
server_bin="${QA_SERVER_BIN:-$work/asman}"
test -x "$server_bin"

start_api() {
  local mode="$1" dsn="$2" admin_token="$3"
  stop_api
  local http_port
  http_port="$(free_port)"
  base_url="http://127.0.0.1:$http_port"
  BIND_ADDR=127.0.0.1 PORT="$http_port" WEB_ROOT="$build_path" DATABASE_URL="$dsn" ADMIN_TOKEN="$admin_token" TRUSTED_PROXY_CIDRS='' "$server_bin" >"$out/server-$mode.log" 2>&1 &
  api_pid=$!
  for attempt in {1..50}; do
    if ! kill -0 "$api_pid" 2>/dev/null; then
      cat "$out/server-$mode.log" >&2
      return 1
    fi
    if curl --no-progress-meter --noproxy 127.0.0.1 --fail --max-time 1 "$base_url/healthz" >/dev/null 2>&1; then
      return 0
    fi
    sleep .2
  done
  cat "$out/server-$mode.log" >&2
  return 1
}
check() {
  BASE_URL="$base_url" QA_OUT="$out" QA_ADMIN_TOKEN="${test_token:-}" QA_DISPOSABLE_DB="${database_mode:-0}" node "$root/tests/$1.mjs" "${@:2}" || results=1
}

start_api no-database '' ''
check api
if [[ "${QA_API_ONLY:-0}" != 1 ]]; then
  check flow
  if [[ "${QA_FLOWS_ONLY:-0}" != 1 ]]; then check browser "$@"; fi
fi
if [[ "${QA_NO_DB_ONLY:-0}" != 1 ]]; then
  pg_port="$(free_port)"
  pg_password="$(node -e 'console.log(require("node:crypto").randomBytes(24).toString("hex"))')"
  (umask 077; printf '%s\n' "$pg_password" > "$work/pg-password")
  "$initdb" -D "$work/pg" --auth-local=trust --auth-host=scram-sha-256 -U asmanqa --encoding=UTF8 --no-locale --pwfile="$work/pg-password" >"$out/postgres-init.log" 2>&1
  rm -- "$work/pg-password"
  "$pg_ctl" -D "$work/pg" -l "$out/postgres.log" -o "-h 127.0.0.1 -p $pg_port -c unix_socket_directories=" -w start >/dev/null
  db_started=1
  database_mode=1
  test_token="$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')"
  start_api database "postgresql://asmanqa:$pg_password@127.0.0.1:$pg_port/postgres?sslmode=disable" "$test_token"
  check api
  if [[ "${QA_API_ONLY:-0}" != 1 ]]; then
    check flow
    check cms-flow
  fi
fi
exit "$results"
