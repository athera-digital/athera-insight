#!/usr/bin/env bash
# One-time (idempotent) VPS bootstrap of the Insight runtime. Run from a checkout as root:
#   sudo deploy/insight/install.sh <tenant>=<odoo db> [...]      e.g. athera=athera_erp demo=demo_prod
# Needs athera-infra platform/clickhouse (its .env) and platform/postgres. Creates:
# - /srv/athera/internal/insight: compose.yaml, web.env + etl.env (root:deploy 640; only missing keys are added),
#   .env IMAGE_TAG=none (the first deploy starts the containers)
# - Postgres role insight_ro (password: platform/postgres/roles/insight_ro.password + ~athadmin/CREDENTIALS.md) with
#   CONNECT + SELECT on the tables the ETL reads, in every listed database (res_users: id, partner_id only)
# - the deploy allowlist entry `insight` and the Cloudflare record insight.athera-digital.com (proxied)
# Never prints secrets.
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "run as root" >&2; exit 1; }
(($#)) || { echo "usage: install.sh <tenant>=<db> [...]" >&2; exit 64; }
src=$(cd "$(dirname "$0")" && pwd)
dir=/srv/athera/internal/insight
roles=/srv/athera/platform/postgres/roles
ch_env=/srv/athera/platform/clickhouse/.env
PSQL=(docker compose -f /srv/athera/platform/postgres/compose.yaml exec -T -u postgres postgres psql -v ON_ERROR_STOP=1 -qAt)
TABLES="res_company res_currency res_partner res_country product_product product_template product_category
account_account account_move account_move_line account_tax sale_order sale_order_line
pos_order pos_order_line pos_payment pos_payment_method stock_quant stock_location stock_move
account_move_line_account_tax_rel mrp_bom mrp_bom_line uom_uom
account_tax_pos_order_line_rel ir_model_data ir_module_module pos_config
athera_3pl_billing athera_3pl_contract athera_3pl_snapshot athera_laundry_order athera_laundry_service_level
purchase_order purchase_order_line purchase_order_stock_picking_rel stock_picking
hr_employee hr_version hr_employee_departure hr_department hr_job"
log() { echo "insight: $*"; }
rand() { openssl rand -base64 48 | tr -d '/+=\n' | cut -c1-"$1"; }

tenants=() dbs=()
for arg; do
  [[ $arg =~ ^([a-z][a-z0-9]{1,29})=([a-z][a-z0-9_]{1,62})$ ]] || { echo "bad argument '$arg'" >&2; exit 64; }
  tenants+=("${BASH_REMATCH[1]}") dbs+=("${BASH_REMATCH[2]}")
done
[[ -f $ch_env ]] || { echo "missing $ch_env (run make apply in athera-infra first)" >&2; exit 1; }

install -d -m 755 "$dir"
install -m 644 "$src/compose.yaml" "$dir/compose.yaml"
[[ -f $dir/.env ]] || { echo "IMAGE_TAG=none" >"$dir/.env"; chmod 644 "$dir/.env"; }

# --- Postgres read-only role ---
if [[ ! -f $roles/insight_ro.password ]]; then
  install -m 600 /dev/null "$roles/insight_ro.password"
  rand 32 >"$roles/insight_ro.password"
  # shellcheck disable=SC2016  # literal backticks (Markdown)
  printf -- '- Postgres role `insight_ro` (%s, Insight ETL, read-only): `%s`\n' "$(date +%F)" \
    "$(cat "$roles/insight_ro.password")" >>/home/athadmin/CREDENTIALS.md
  chown athadmin:athadmin /home/athadmin/CREDENTIALS.md && chmod 600 /home/athadmin/CREDENTIALS.md
  log "role password generated"
fi
pw=$(cat "$roles/insight_ro.password")
# The password goes over stdin (\set), never on a command line.
{ printf "\\set pw '%s'\n" "$pw"; cat <<'SQL'; } | "${PSQL[@]}"
SELECT 'CREATE ROLE insight_ro LOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'insight_ro') \gexec
ALTER ROLE insight_ro WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'pw';
ALTER ROLE insight_ro SET default_transaction_read_only = on;
SQL
for db in "${dbs[@]}"; do
  "${PSQL[@]}" -d "$db" -v db="$db" -v tables="$TABLES" <<'SQL'
GRANT CONNECT ON DATABASE :"db" TO insight_ro;
GRANT USAGE ON SCHEMA public TO insight_ro;
SELECT format('GRANT SELECT ON public.%I TO insight_ro', t)
  FROM unnest(string_to_array(regexp_replace(:'tables', '\s+', ' ', 'g'), ' ')) AS t
 WHERE to_regclass('public.' || t) IS NOT NULL \gexec
GRANT SELECT (id, partner_id) ON public.res_users TO insight_ro;
SQL
  log "grants in $db"
done

# --- env files (only missing keys are added; existing values are kept) ---
for f in web.env etl.env; do [[ -f $dir/$f ]] || install -m 640 -o root -g deploy /dev/null "$dir/$f"; done
add() { grep -q "^$2=" "$dir/$1" || { printf '%s=%s\n' "$2" "$3" >>"$dir/$1"; log "$1: $2 added"; }; }
ch() { grep "^$1=" "$ch_env" | cut -d= -f2-; }
add web.env CLICKHOUSE_HOST clickhouse
add web.env CLICKHOUSE_USER insight_web
add web.env CLICKHOUSE_PASSWORD "$(ch CH_INSIGHT_WEB_PASSWORD)"
add web.env INSIGHT_SESSION_SECRET "$(rand 48)"
add etl.env CLICKHOUSE_HOST clickhouse
add etl.env CLICKHOUSE_USER insight_etl
add etl.env CLICKHOUSE_PASSWORD "$(ch CH_INSIGHT_ETL_PASSWORD)"
for i in "${!tenants[@]}"; do
  T=${tenants[$i]^^}
  add web.env "INSIGHT_SSO_KEY_$T" "$(openssl rand -hex 32)"
  add etl.env "ETL_${T}_DSN" "postgresql://insight_ro:$pw@postgres:5432/${dbs[$i]}"
done
current=$(grep '^ETL_TENANTS=' "$dir/etl.env" | cut -d= -f2- || true)
IFS=, read -ra cur <<<"$current"
all=$(printf '%s\n' "${cur[@]}" "${tenants[@]}" | awk 'NF && !seen[$0]++' | paste -sd,)
if [[ $current != "$all" ]]; then
  sed -i '/^ETL_TENANTS=/d' "$dir/etl.env" && echo "ETL_TENANTS=$all" >>"$dir/etl.env"
  log "etl.env: ETL_TENANTS=$all"
fi

# --- deploy allowlist + DNS ---
grep -q '^insight ' /srv/athera/deploy-allowlist || { echo "insight $dir" >>/srv/athera/deploy-allowlist; log "allowlisted"; }
cf_hdr=$(mktemp) && trap 'rm -f "$cf_hdr"' EXIT
printf 'Authorization: Bearer %s\n' "$(cat /srv/athera/platform/proxy/secrets/cf_dns_api_token)" >"$cf_hdr"
cf() { curl -4 -sf -X "$1" -H @"$cf_hdr" -H 'Content-Type: application/json' "https://api.cloudflare.com/client/v4$2" ${3:+--data "$3"}; }
zone=$(cf GET "/zones?name=athera-digital.com" | jq -r '.result[0].id')
if [[ -n $(cf GET "/zones/$zone/dns_records?type=A&name=insight.athera-digital.com" | jq -r '.result[0].id // empty') ]]; then
  log "dns exists"
else
  cf POST "/zones/$zone/dns_records" '{"type":"A","name":"insight","content":"76.13.18.35","proxied":true}' \
    | jq -e '.success' >/dev/null && log "dns created (proxied)"
fi
log "ready; the first deploy (tag v*) starts web + etl"
