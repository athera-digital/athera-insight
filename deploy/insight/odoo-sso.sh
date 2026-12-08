#!/usr/bin/env bash
# Turns on Insight SSO in one Odoo database. Run as root after install.sh, once the instance runs an image with the
# athera_insight addon (athera-odoo >= 20.0-0.2.0):
#   sudo deploy/insight/odoo-sso.sh <tenant> <odoo compose dir> <db>
#   e.g. athera /srv/athera/internal/erp athera_erp · demo /srv/athera/odoo-saas/shared demo_prod
# Installs/updates the addon, sets athera_insight.tenant + athera_insight.sso_key (the key from web.env, never
# printed) and adds the admin user to the Insight group. Other users: the client admin adds them in Odoo.
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "run as root" >&2; exit 1; }
tenant=${1:?usage: odoo-sso.sh <tenant> <compose dir> <db>} dir=${2:?} db=${3:?}
[[ $tenant =~ ^[a-z][a-z0-9]{1,29}$ && $db =~ ^[a-z][a-z0-9_]{1,62}$ && -f $dir/compose.yaml ]] || { echo "bad arguments" >&2; exit 64; }
key=$(grep "^INSIGHT_SSO_KEY_${tenant^^}=" /srv/athera/internal/insight/web.env | cut -d= -f2-)
[[ $key =~ ^[0-9a-f]{64}$ ]] || { echo "no SSO key for $tenant in web.env (run install.sh)" >&2; exit 1; }

cd "$dir"
# Work inside the running container: `compose run` would take IMAGE_TAG from .env, which athera-deploy does not update.
# /entrypoint.sh supplies the DB host/user/password from the container's env and secret file.
docker compose exec -T odoo /entrypoint.sh odoo -d "$db" -i athera_insight --stop-after-init --no-http --log-level=warn
# The script reaches odoo shell on stdin; the key is passed by name (-e VAR) from this environment, never in argv.
export INSIGHT_TENANT=$tenant INSIGHT_KEY=$key
docker compose exec -T -e INSIGHT_TENANT -e INSIGHT_KEY odoo /entrypoint.sh odoo shell -d "$db" --no-http \
  --log-level=warn <<'PY'
import os
module = env["ir.module.module"].search([("name", "=", "athera_insight"), ("state", "=", "installed")])
assert module, "athera_insight is not installed"
params = env["ir.config_parameter"].sudo()
params.set_str("athera_insight.tenant", os.environ["INSIGHT_TENANT"])
params.set_str("athera_insight.sso_key", os.environ["INSIGHT_KEY"])
env.ref("base.user_admin").write({"group_ids": [(4, env.ref("athera_insight.group_insight_user").id)]})
env.cr.commit()
print("athera_insight:", module.state, "tenant:", params.get_str("athera_insight.tenant"),
      "url:", params.get_str("athera_insight.url"))
PY
