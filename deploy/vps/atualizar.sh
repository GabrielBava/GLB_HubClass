#!/usr/bin/env bash
# Vero Academy — atualiza para a versão mais recente do GitHub, mantendo banco, arquivos e configuração.
# Uso: sudo bash deploy/vps/atualizar.sh   (ou, na VPS do conector do WhatsApp: vero-academy atualizar)
#
# Etapas: backup → versão nova (git pull) → compilação → reinício. Se a compilação falhar, volta para a versão
# anterior e compila de novo, para a Academy continuar no ar.
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE=/etc/vero-academy.env
SERVICE=vero-academy
PASTA="${VERO_PASTA:-/opt/vero-whatsapp}"
NODE_IMAGEM=node:22-bookworm-slim
[ "$(id -u)" -eq 0 ] || { echo "Rode como root: sudo bash deploy/vps/atualizar.sh" >&2; exit 1; }
cd "$APP_DIR"

COM_CONECTOR=0
[ -f "$PASTA/docker-compose.academy.yml" ] && COM_CONECTOR=1
if [ "$COM_CONECTOR" = 0 ] && [ ! -f "$ENV_FILE" ]; then
  echo "Instale primeiro: sudo DOMINIO=... bash deploy/vps/instalar.sh" >&2
  exit 1
fi

# 1ª etapa: backup e versão nova. O git pull pode trocar este próprio arquivo, então a 2ª etapa roda já com o
# arquivo novo (exec), sabendo qual era a versão anterior.
if [ "${1:-}" != "--compilar" ]; then
  echo "==> Backup antes de atualizar"
  bash deploy/vps/backup.sh
  ANTES="$(git rev-parse HEAD)"
  echo "==> Baixando a versão mais recente"
  git pull --ff-only
  exec bash "$APP_DIR/deploy/vps/atualizar.sh" --compilar "$ANTES"
fi
ANTES="${2:-}"

compilar() {
  if [ "$COM_CONECTOR" = 1 ]; then
    docker run --rm -v "$APP_DIR":/app -w /app -e NODE_OPTIONS=--max-old-space-size=1536 "$NODE_IMAGEM" \
      sh -c "npm ci --include=dev --no-audit --no-fund --loglevel=error && npx vite build --logLevel warn && npx tsc -p tsconfig.server.json"
  else
    npm ci --include=dev --no-audit --no-fund --loglevel=error \
      && NODE_OPTIONS="--max-old-space-size=1536" npx vite build --logLevel warn \
      && npx tsc -p tsconfig.server.json
  fi
}

reiniciar() {
  chmod -R a+rX "$APP_DIR"
  if [ "$COM_CONECTOR" = 1 ]; then
    # O banco é atualizado sozinho quando a Academy inicia
    (cd "$PASTA" && docker compose restart academy >/dev/null)
  else
    set -a
    # shellcheck source=/dev/null
    . "$ENV_FILE"
    set +a
    node dist/server/server/scripts/migrate.js
    systemctl restart "$SERVICE"
  fi
}

saude() {
  if [ "$COM_CONECTOR" = 1 ]; then
    (cd "$PASTA" && docker compose exec -T academy node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>r.text()).then(t=>console.log(t)).catch(()=>process.exit(1))" 2>/dev/null)
  else
    curl -fsS "http://127.0.0.1:${PORT:-3001}/api/health"
  fi
}

echo "==> Compilando (alguns minutos numa VPS pequena; a tela fica parada, é normal)"
if ! compilar; then
  if [ -n "$ANTES" ] && [ "$(git rev-parse HEAD)" != "$ANTES" ]; then
    echo "A compilação da versão nova falhou. Voltando para a versão anterior ($ANTES)..." >&2
    git reset -q --hard "$ANTES"
    compilar && reiniciar
  fi
  echo "Atenção: a atualização não foi aplicada. A Academy continua na versão anterior. Envie estas mensagens ao suporte." >&2
  exit 1
fi
echo "==> Reiniciando a Academy"
reiniciar
for _ in $(seq 1 36); do
  if saude; then echo; echo "Atualizado."; exit 0; fi
  sleep 5
done
if [ "$COM_CONECTOR" = 1 ]; then
  echo "Atenção: a Academy não respondeu. Veja: vero-academy registros" >&2
else
  echo "Atenção: o serviço não respondeu. Veja: sudo journalctl -u $SERVICE -n 80" >&2
fi
exit 1
