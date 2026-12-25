#!/usr/bin/env bash
# Vero Academy — instalação num servidor VPS Ubuntu 22.04 ou 24.04 (Locaweb, HostGator ou outra), com HTTPS no subdomínio.
#
# Duas formas, escolhidas sozinhas:
#   - VPS que já roda o conector do WhatsApp Lite do CRM (pasta /opt/vero-whatsapp, como a VPS da Locaweb): a Academy
#     entra no mesmo Docker, atrás do mesmo Caddy (deploy/vps/instalar-com-conector.sh). Nada do WhatsApp é desligado.
#   - VPS sem o conector: Node.js, PostgreSQL e Caddy instalados direto no sistema (o restante deste arquivo).
#
# Uso (como root, dentro da pasta do sistema baixada do GitHub):
#   sudo DOMINIO=academy.veroconsorciosbr.com.br \
#        CRM_URL=https://crm.veroconsorciosbr.com.br \
#        CRM_ACADEMY_SECRET='o mesmo segredo cadastrado no CRM' \
#        bash deploy/vps/instalar.sh
#
# Variáveis:
#   DOMINIO               subdomínio da Academy (o DNS precisa apontar para o IP desta VPS). Obrigatório.
#   CRM_URL               endereço do CRM (login único pelo menu Treinamentos e avisos no sino do CRM).
#   CRM_ACADEMY_SECRET    segredo compartilhado com o CRM, o mesmo valor nos dois (mínimo de 32 caracteres).
#   BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD   (opcional) administrador de emergência, criado só se ainda não
#                         houver administrador. Sem eles, o primeiro administrador do CRM que abrir a Academy vira
#                         administrador daqui.
#   PORTA=3001            porta interna (só o Caddy fala com ela).
#   WORD=1                instala o LibreOffice para converter apostilas em Word (.docx) para PDF (usa ~600 MB).
#
# Pode rodar de novo a qualquer momento: mantém o banco, os arquivos e os segredos já gerados.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
DATA_DIR=/var/lib/vero-academy
ENV_FILE=/etc/vero-academy.env
BACKUP_DIR=/var/backups/vero-academy
SERVICE=vero-academy
APP_USER=academy
PORTA="${PORTA:-3001}"
DOMINIO="${DOMINIO:-}"
CRM_URL="${CRM_URL:-}"
CRM_ACADEMY_SECRET="${CRM_ACADEMY_SECRET:-}"
WORD="${WORD:-0}"

falha() { echo "ERRO: $*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || falha "rode como root: sudo DOMINIO=... bash deploy/vps/instalar.sh"
# VPS que já roda o conector do WhatsApp Lite do CRM (e o n8n), como a da Locaweb: o Caddy dele ocupa as portas 80 e
# 443, então a Academy entra no mesmo Docker Compose, atrás dele (MODO=servidor força a instalação comum).
if [ -f "${VERO_PASTA:-/opt/vero-whatsapp}/docker-compose.yml" ] && [ "${MODO:-}" != "servidor" ]; then
  echo "==> Conector do WhatsApp encontrado nesta VPS: a Academy vai rodar junto dele, atrás do mesmo Caddy."
  exec bash "$(dirname "$0")/instalar-com-conector.sh"
fi
if command -v ss >/dev/null 2>&1 && ss -Hltn '( sport = :443 )' 2>/dev/null | grep -q . && ! systemctl is-active --quiet caddy 2>/dev/null; then
  falha "a porta 443 já está em uso por outro programa nesta VPS (outro servidor web?). Libere a porta ou fale com o suporte antes de instalar."
fi
command -v apt-get >/dev/null 2>&1 || falha "este instalador é para Ubuntu (escolha Ubuntu 22.04 ou 24.04 ao contratar a VPS)."
[ -n "$DOMINIO" ] || falha "informe o subdomínio: DOMINIO=academy.veroconsorciosbr.com.br"
[ -f "$APP_DIR/package.json" ] || falha "rode a partir da pasta do sistema (git clone ... && cd ... && bash deploy/vps/instalar.sh)."
if [ -n "$CRM_ACADEMY_SECRET" ] && [ "${#CRM_ACADEMY_SECRET}" -lt 32 ]; then falha "CRM_ACADEMY_SECRET precisa de pelo menos 32 caracteres."; fi
if [ -n "$CRM_ACADEMY_SECRET" ] && [ -z "$CRM_URL" ]; then falha "CRM_ACADEMY_SECRET exige CRM_URL (o endereço do CRM)."; fi
echo "==> Vero Academy: instalando a partir de $APP_DIR para https://$DOMINIO"
export DEBIAN_FRONTEND=noninteractive

# 1. Pacotes: Node.js 22 (NodeSource), PostgreSQL, Caddy (HTTPS automático) e utilitários
apt-get update -y
apt-get install -y ca-certificates curl gnupg git postgresql openssl
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  echo "==> Instalando o Node.js 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
NODE_BIN="$(command -v node)"
if ! command -v caddy >/dev/null 2>&1; then
  echo "==> Instalando o Caddy"
  # Ubuntu 24.04 já traz o Caddy no repositório oficial; nas versões anteriores, usa o repositório do próprio Caddy.
  apt-get install -y caddy 2>/dev/null || true
fi
if ! command -v caddy >/dev/null 2>&1; then
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi
if [ "$WORD" = "1" ]; then apt-get install -y --no-install-recommends libreoffice-writer-nogui fonts-dejavu; fi

# 2. Usuário do serviço e pastas de dados (apostilas, capas e arquivos enviados ficam em $DATA_DIR)
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$DATA_DIR" "$BACKUP_DIR"
chown -R "$APP_USER:$APP_USER" "$DATA_DIR"
chmod 750 "$DATA_DIR" "$BACKUP_DIR"

# 3. Banco PostgreSQL local (usuário e senha gerados uma única vez)
systemctl enable --now postgresql >/dev/null 2>&1 || true
gerar() { "$NODE_BIN" -e "console.log(require('crypto').randomBytes($1).toString('base64url'))"; }
if [ ! -f "$ENV_FILE" ]; then
  DB_PASS="$(gerar 24)"
  if sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='academy'" | grep -q 1; then
    sudo -u postgres psql -qc "ALTER ROLE academy WITH LOGIN PASSWORD '$DB_PASS'"
  else
    sudo -u postgres psql -qc "CREATE ROLE academy WITH LOGIN PASSWORD '$DB_PASS'"
  fi
  sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='academy'" | grep -q 1 || sudo -u postgres createdb -O academy academy

  # 4. Configuração (segredos gerados uma única vez; o arquivo só é lido pelo root e pelo serviço)
  cat > "$ENV_FILE" <<EOF
# Configuração da Vero Academy. Depois de alterar: sudo systemctl restart $SERVICE
NODE_ENV=production
HOST=127.0.0.1
PORT=$PORTA
APP_ORIGIN=https://$DOMINIO
TRUST_PROXY=true
DATABASE_URL=postgresql://academy:$DB_PASS@127.0.0.1:5432/academy
APP_SECRET=$(gerar 48)
DATA_DIR=$DATA_DIR
STORAGE_DRIVER=local
DOCX_CONVERSION=$([ "$WORD" = "1" ] && echo true || echo false)
LOG_LEVEL=info
# Configuração inicial em https://$DOMINIO/configuracao-inicial (só enquanto não houver administrador)
SETUP_TOKEN=$(gerar 24)
# Login único pelo menu Treinamentos do CRM e avisos no sino do CRM
CRM_URL=
CRM_ACADEMY_SECRET=
# E-mail (opcional): SMTP_HOST=... SMTP_PORT=587 SMTP_USER=... SMTP_PASS=... MAIL_FROM="Vero Academy <nao-responda@veroconsorciosbr.com.br>"
EOF
  chmod 600 "$ENV_FILE"
fi
# Atualiza o domínio e a integração com o CRM a cada execução (os segredos gerados continuam os mesmos)
definir() {
  local tmp; tmp="$(mktemp)"
  grep -v "^$1=" "$ENV_FILE" > "$tmp" || true
  printf '%s=%s\n' "$1" "$2" >> "$tmp"
  cat "$tmp" > "$ENV_FILE"; rm -f "$tmp"
}
definir APP_ORIGIN "https://$DOMINIO"
[ -n "$CRM_URL" ] && definir CRM_URL "${CRM_URL%/}"
[ -n "$CRM_ACADEMY_SECRET" ] && definir CRM_ACADEMY_SECRET "$CRM_ACADEMY_SECRET"
set -a
# shellcheck source=/dev/null
. "$ENV_FILE"
set +a

# 5. Compila a interface e o servidor
echo "==> Instalando as dependências e compilando (alguns minutos)"
cd "$APP_DIR"
npm ci --include=dev --no-audit --no-fund
NODE_OPTIONS="--max-old-space-size=1536" npx vite build
npx tsc -p tsconfig.server.json
chown -R root:root "$APP_DIR"
chmod -R a+rX "$APP_DIR"

# 6. Tabelas do banco e administrador de emergência (opcional)
"$NODE_BIN" dist/server/server/scripts/migrate.js
if [ -n "${BOOTSTRAP_ADMIN_EMAIL:-}" ] && [ -n "${BOOTSTRAP_ADMIN_PASSWORD:-}" ]; then
  BOOTSTRAP_ADMIN_EMAIL="$BOOTSTRAP_ADMIN_EMAIL" BOOTSTRAP_ADMIN_PASSWORD="$BOOTSTRAP_ADMIN_PASSWORD" BOOTSTRAP_ADMIN_NAME="${BOOTSTRAP_ADMIN_NAME:-}" \
    "$NODE_BIN" dist/server/server/scripts/bootstrap-admin.js
fi

# 7. Serviço (sobe com a máquina e reinicia se cair)
cat > "/etc/systemd/system/$SERVICE.service" <<EOF
[Unit]
Description=Vero Academy (plataforma de treinamentos)
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=simple
User=$APP_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
ExecStart=$NODE_BIN dist/server/server/index.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true
ReadWritePaths=$DATA_DIR

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null
systemctl restart "$SERVICE"

# 8. HTTPS no subdomínio: o Caddy obtém e renova o certificado sozinho (assim que o DNS apontar para esta VPS)
cat > /etc/caddy/Caddyfile <<EOF
$DOMINIO {
	encode gzip
	request_body {
		max_size 120MB
	}
	reverse_proxy 127.0.0.1:$PORTA
}
EOF
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
systemctl enable caddy >/dev/null 2>&1 || true
systemctl restart caddy

# 9. Backup diário do banco e dos arquivos (guarda 14 dias em $BACKUP_DIR)
cat > /etc/cron.d/vero-academy-backup <<EOF
# Backup diário da Vero Academy (banco e arquivos enviados)
17 3 * * * root bash $APP_DIR/deploy/vps/backup.sh >> /var/log/vero-academy-backup.log 2>&1
EOF

# 10. Firewall (se o ufw estiver ativo): SSH, HTTP e HTTPS
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
fi

# 11. Conferência
echo "==> Conferindo o serviço"
for _ in $(seq 1 30); do
  curl -fsS "http://127.0.0.1:$PORTA/api/health" -o /tmp/vero-academy-health.json 2>/dev/null && break
  sleep 2
done
IP="$(curl -fsS4 --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
echo
if [ -s /tmp/vero-academy-health.json ]; then
  echo "Pronto! Vero Academy em execução."
  echo "  Diagnóstico ..... $(cat /tmp/vero-academy-health.json)"
else
  echo "Atenção: o serviço ainda não respondeu. Veja os registros: sudo journalctl -u $SERVICE -n 80"
fi
echo "  Endereço ........ https://$DOMINIO (o DNS do subdomínio precisa apontar para $IP; registro A)"
echo "  Primeiro acesso . pelo menu Treinamentos do CRM (ou https://$DOMINIO/configuracao-inicial com o SETUP_TOKEN de $ENV_FILE)"
echo "  No CRM (Vercel) . ACADEMY_URL=https://$DOMINIO e o mesmo CRM_ACADEMY_SECRET, depois Redeploy"
echo "  Situação ........ sudo systemctl status $SERVICE   ·   registros: sudo journalctl -u $SERVICE -f"
echo "  Atualizar ....... sudo bash $APP_DIR/deploy/vps/atualizar.sh"
echo "  Backups ......... $BACKUP_DIR (todo dia às 3h17)"
