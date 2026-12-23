#!/usr/bin/env bash
# Vero Academy — atualiza para a versão mais recente do GitHub, mantendo banco, arquivos e configuração.
# Uso: sudo bash deploy/vps/atualizar.sh
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE=/etc/vero-academy.env
SERVICE=vero-academy
[ "$(id -u)" -eq 0 ] || { echo "Rode como root: sudo bash deploy/vps/atualizar.sh" >&2; exit 1; }
[ -f "$ENV_FILE" ] || { echo "Instale primeiro: sudo DOMINIO=... bash deploy/vps/instalar.sh" >&2; exit 1; }
cd "$APP_DIR"
echo "==> Backup antes de atualizar"
bash deploy/vps/backup.sh
echo "==> Baixando a versão mais recente"
git pull --ff-only
echo "==> Compilando"
npm ci --include=dev --no-audit --no-fund
NODE_OPTIONS="--max-old-space-size=1536" npx vite build
npx tsc -p tsconfig.server.json
chmod -R a+rX "$APP_DIR"
set -a
# shellcheck source=/dev/null
. "$ENV_FILE"
set +a
node dist/server/server/scripts/migrate.js
systemctl restart "$SERVICE"
sleep 3
PORTA="${PORT:-3001}"
for _ in $(seq 1 20); do curl -fsS "http://127.0.0.1:$PORTA/api/health" && echo && echo "Atualizado." && exit 0; sleep 2; done
echo "Atenção: o serviço não respondeu. Veja: sudo journalctl -u $SERVICE -n 80" >&2
exit 1
