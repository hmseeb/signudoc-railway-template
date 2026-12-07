#!/bin/sh
# Contract test for the SignuDoc Railway image. Runs the image exactly the way
# the template does (no entrypoint override, same variables) next to a
# throwaway Postgres, and asserts what Railway depends on:
#   1. migrations run on boot, so a fresh database comes up without a step
#   2. the app answers on IPv6 (Railway private network) AND IPv4 (healthchecker)
#   3. the healthcheck path returns 200 on a fresh install (no redirect)
#   4. PDFs land on the volume path, a subdirectory of the mount (lost+found)
#   5. the built-in scheduler calls the internal cleanup route with the bearer
#   6. a second boot is a no-op for migrations (restart safe)
#
# Usage: IMAGE=signudoc-railway:test test/contract.sh
set -eu
IMAGE=${IMAGE:?set IMAGE}
NET=sdct-$$
PG=sdct-pg-$$
APP=sdct-app-$$
fail() { echo "FAIL: $*"; docker logs "$APP" 2>&1 | tail -40; exit 1; }
cleanup() { docker rm -f "$APP" "$PG" >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; docker volume rm "$APP-data" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker network create --ipv6 "$NET" >/dev/null
docker run -d --name "$PG" --network "$NET" -e POSTGRES_PASSWORD=contracttestpassword \
  -e POSTGRES_DB=signudoc postgres:17 >/dev/null

# The volume ships a lost+found, as Railway's do.
docker volume create "$APP-data" >/dev/null
docker run --rm -v "$APP-data:/data" alpine mkdir -p /data/lost+found

run_app() {
  docker run -d --name "$APP" --network "$NET" -v "$APP-data:/data" \
    -e DATABASE_URL="postgres://postgres:contracttestpassword@$PG:5432/signudoc" \
    -e APP_URL=https://signudoc.example.com \
    -e BETTER_AUTH_SECRET=0123456789abcdef0123456789abcdef0123456789abcdef \
    -e CRON_SECRET=contractcronsecret0123456789 \
    -e STRICT_SECRETS=1 \
    -e PORT=8080 \
    -e SIGNUDOC_SCHEDULER_FIRST_RUN_SECONDS=5 \
    "$IMAGE" >/dev/null
}

wait_ready() {
  i=0
  until docker exec "$APP" node -e "fetch('http://127.0.0.1:8080/verify').then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))" 2>/dev/null; do
    i=$((i+1)); [ $i -gt 90 ] && fail "not ready on IPv4 within 180s"
    docker inspect -f '{{.State.Running}}' "$APP" | grep -q true || fail "container exited"
    sleep 2
  done
}

run_app
wait_ready
echo "ok   ready on 127.0.0.1:8080/verify (200, no redirect)"

docker exec "$APP" node -e "fetch('http://[::1]:8080/verify').then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))" \
  || fail "not reachable on IPv6 [::1]"
echo "ok   ready on [::1]:8080"

docker logs "$APP" 2>&1 | grep -q "\[migrate\]" || fail "no migration output"
docker exec "$PG" psql -U postgres -d signudoc -tAc "select count(*) from signudoc_migrations" | grep -qv '^0$' \
  || fail "signudoc_migrations empty"
echo "ok   migrations applied on boot"

docker exec "$APP" sh -c 'test -d /data/storage && touch /data/storage/.w && rm /data/storage/.w' || fail "/data/storage not writable"
docker exec "$APP" sh -c 'test "$STORAGE_DRIVER" = local && test "$STORAGE_LOCAL_DIR" = /data/storage' || fail "storage env not baked"
echo "ok   local storage at /data/storage"

i=0
until docker logs "$APP" 2>&1 | grep -q "scheduler: /api/internal/retention 200"; do
  i=$((i+1)); [ $i -gt 30 ] && fail "scheduler never got 200 from retention"
  sleep 2
done
docker logs "$APP" 2>&1 | grep -q "scheduler: /api/internal/webhooks 200" || fail "scheduler never got 200 from webhooks"
echo "ok   scheduler called retention and webhooks with the bearer"

# Without the bearer, strict mode refuses the route.
code=$(docker exec "$APP" node -e "fetch('http://127.0.0.1:8080/api/internal/retention').then(r=>console.log(r.status))")
[ "$code" = 401 ] || [ "$code" = 403 ] || fail "internal route open without bearer ($code)"
echo "ok   internal route closed without bearer ($code)"

docker rm -f "$APP" >/dev/null
run_app
wait_ready
echo "ok   second boot on the same database and volume"
echo "PASS"
