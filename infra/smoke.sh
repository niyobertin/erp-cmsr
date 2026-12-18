#!/usr/bin/env sh
# Starts the production stack with throwaway values and checks that the page and the API answer.
# `smoke.sh` checks the stand-alone stack over HTTPS; `smoke.sh dokploy` checks the Dokploy one.
set -eu
cd "$(dirname "$0")"
if [ "${1:-}" = dokploy ]; then file=docker-compose.dokploy.yml env=.env; else file=docker-compose.prod.yml env=.env.production; fi
[ -e "$env" ] && { echo "$env exists: this script would overwrite it"; exit 1; }
cp .env.production.example "$env"
set_value() { sed -i "s|^$1=.*|$1=$2|" "$env"; }
set_value SITE_ADDRESS localhost
set_value POSTGRES_PASSWORD "$(openssl rand -hex 24)"
set_value JWT_ACCESS_SECRET "$(openssl rand -hex 48)"
set_value JWT_REFRESH_SECRET "$(openssl rand -hex 48)"
set_value APP_ENCRYPTION_KEY "$(openssl rand -base64 32)"
set_value VSDC_BASE_URL http://vsdc.invalid
set_value VSDC_TIN 999991130
set_value VSDC_DEVICE_SERIAL smoke
set_value SMTP_HOST smtp.invalid
compose() { docker compose -f "$file" --env-file "$env" "$@"; }
# On a failure in GitHub Actions the last lines also become an annotation, readable without opening the log.
report() {
  status=$?
  compose logs --tail 60 || true
  if [ "$status" -ne 0 ] && [ -n "${GITHUB_ACTIONS:-}" ]; then
    printf '::error title=Stack did not start::%s\n' "$( { compose ps -a; compose logs --no-color --tail 25; tail -n 30 "$output"; } 2>&1 | tail -c 3500 | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')"
  fi
  compose down -v
  rm -f "$env" "$output"
}
output=$(mktemp)
trap report EXIT
compose up -d --build --wait --wait-timeout 300 > "$output" 2>&1 || { tail -n 80 "$output"; exit 1; }
if [ "${1:-}" = dokploy ]; then
  # Nothing is published: ask from inside the web container, as Traefik would.
  compose exec -T web wget -qO- http://localhost/api/v1/health
  compose exec -T web wget -qO- http://localhost/login | grep -q '<div id="root"'
else
  curl -fsSk --retry 20 --retry-delay 3 --retry-all-errors https://localhost/api/v1/health
  curl -fsSk https://localhost/login | grep -q '<div id="root"'
fi
compose exec -T api pg_dump --version
sleep 10
test -n "$(compose ps --status running -q worker)"
echo "smoke test passed"
