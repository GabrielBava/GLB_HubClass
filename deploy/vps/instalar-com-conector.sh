#!/usr/bin/env bash
# Vero Academy na mesma VPS do conector do WhatsApp Lite (e do n8n) do CRM — ex.: a VPS da Locaweb do CRM.
#
# O conector já ocupa as portas 80 e 443 com o Caddy dele (Docker, em /opt/vero-whatsapp). Em vez de instalar outro
# servidor web, a Academy entra no mesmo Docker Compose, como o n8n: serviço "academy" (Node.js 22) e banco próprio
# "academy-db" (PostgreSQL 16), atrás do mesmo Caddy, com HTTPS automático no subdomínio.
#
# Chamado por deploy/vps/instalar.sh quando encontra o conector; também pode ser rodado direto:
#   sudo DOMINIO=academy.veroconsorciosbr.com.br CRM_URL=https://crm.veroconsorciosbr.com.br \
#        CRM_ACADEMY_SECRET='o mesmo segredo do CRM' bash deploy/vps/instalar-com-conector.sh
#
# Rodar de novo atualiza a configuração e mantém o banco, os arquivos e os segredos.
# Antes de mexer nos arquivos do conector (Caddyfile e .env), guarda uma cópia; se algo não validar, volta a cópia.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
PASTA="${VERO_PASTA:-/opt/vero-whatsapp}"
BACKUP_DIR=/var/backups/vero-academy
NODE_IMAGEM=node:22-bookworm-slim
PG_IMAGEM=postgres:16-alpine
DOMINIO="${DOMINIO:-}"
CRM_URL="${CRM_URL:-}"
CRM_ACADEMY_SECRET="${CRM_ACADEMY_SECRET:-}"

etapa() { printf '\n==> %s\n' "$*"; }
aviso() { printf 'Aviso: %s\n' "$*"; }
falha() { printf '\nERRO: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || falha "rode como root: sudo DOMINIO=... bash deploy/vps/instalar.sh"
[ -f "$PASTA/docker-compose.yml" ] && [ -f "$PASTA/.env" ] && [ -f "$PASTA/Caddyfile" ] \
  || falha "o conector do WhatsApp não foi encontrado em $PASTA. Para uma VPS sem o conector, use: MODO=servidor bash deploy/vps/instalar.sh"
docker compose version >/dev/null 2>&1 || falha "o Docker Compose não está disponível nesta VPS."
[ "${WORD:-0}" = "1" ] && aviso "a conversão de Word (WORD=1) não está disponível nesta forma de instalação; as apostilas entram em PDF."

cd "$PASTA"
ler() { grep -m1 "^$1=" "${2:-.env}" 2>/dev/null | cut -d= -f2- || true; }

# ---------------------------------------------------------------- endereço e integração com o CRM
[ -n "$DOMINIO" ] || DOMINIO="$(ler ACADEMY_DOMINIO academy.env)"
[ -n "$DOMINIO" ] || falha "informe o subdomínio da Academy: DOMINIO=academy.veroconsorciosbr.com.br"
DOMINIO="$(printf '%s' "$DOMINIO" | tr '[:upper:]' '[:lower:]' | sed -E 's#^https?://##; s#/.*$##')"
[[ "$DOMINIO" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || falha "domínio inválido: $DOMINIO"
for outro in "$(ler DOMINIO)" "$(ler N8N_DOMINIO n8n.env)"; do
  [ -n "$outro" ] && [ "$outro" = "$DOMINIO" ] && falha "$DOMINIO já é usado pelo conector ou pelo n8n. Use um subdomínio próprio para a Academy (ex.: academy.veroconsorciosbr.com.br)."
done
[ -n "$CRM_URL" ] || CRM_URL="$(ler CRM_URL academy.env)"
[ -n "$CRM_URL" ] || CRM_URL="$(ler CRM_URL crm.env)"
CRM_URL="${CRM_URL%/}"
[ -n "$CRM_ACADEMY_SECRET" ] || CRM_ACADEMY_SECRET="$(ler CRM_ACADEMY_SECRET academy.env)"
if [ -n "$CRM_ACADEMY_SECRET" ] && [ "${#CRM_ACADEMY_SECRET}" -lt 32 ]; then falha "CRM_ACADEMY_SECRET precisa de pelo menos 32 caracteres."; fi
if [ -n "$CRM_ACADEMY_SECRET" ] && [ -z "$CRM_URL" ]; then falha "CRM_ACADEMY_SECRET exige CRM_URL (o endereço do CRM)."; fi
SEGREDO_NOVO=0
if [ -z "$CRM_ACADEMY_SECRET" ] && [ -n "$CRM_URL" ]; then
  # Sem segredo informado: gera um aqui (uma vez; fica em academy.env) e mostra no fim para cadastrar na Vercel do CRM
  CRM_ACADEMY_SECRET="$(openssl rand -base64 48 | tr -d '\n=' | tr '+/' '-_')"
  SEGREDO_NOVO=1
fi
[ -n "$CRM_ACADEMY_SECRET" ] || aviso "sem CRM_URL, o menu Treinamentos do CRM ainda não abre a Academy (dá para rodar de novo depois com CRM_URL=...)."

IP="$(curl -fsS4 --max-time 8 https://api.ipify.org 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}')"
APONTA="$(getent ahostsv4 "$DOMINIO" 2>/dev/null | awk 'NR==1 {print $1}' || true)"
if [ -z "$APONTA" ]; then
  aviso "$DOMINIO ainda não aponta para nenhum IP. Crie o registro A no DNS apontando para ${IP:-o IP desta VPS}; o HTTPS sai sozinho depois."
elif [ -n "$IP" ] && [ "$APONTA" != "$IP" ]; then
  aviso "$DOMINIO aponta para $APONTA, mas esta VPS é $IP. Corrija o registro A no DNS; o HTTPS sai sozinho depois."
fi

# ---------------------------------------------------------------- memória
MEM_MB="$(awk '/^MemTotal/ {print int($2/1024)}' /proc/meminfo)"
SWAP_MB="$(awk '/^SwapTotal/ {print int($2/1024)}' /proc/meminfo)"
if [ "$MEM_MB" -lt 1900 ]; then
  aviso "a VPS tem $MEM_MB MB de memória (e $SWAP_MB MB de swap). Com o conector$([ -f n8n.env ] && echo ', o n8n') e a Academy juntos, recomendamos 2 GB ou mais (no painel da Locaweb, mude o plano da VPS)."
  [ "$SWAP_MB" -ge 1000 ] || falha "sem memória de troca (swap) suficiente para compilar a Academy. Rode antes o instalador do conector (ele cria o swap) ou aumente a memória da VPS."
fi

# ---------------------------------------------------------------- segredos (gerados uma vez e mantidos)
etapa "Configuração da Academy em $PASTA (academy.env)"
DB_SENHA="$(ler ACADEMY_DB_PASSWORD academy.env)"; [ -n "$DB_SENHA" ] || DB_SENHA="$(openssl rand -hex 16)"
APP_SECRET="$(ler APP_SECRET academy.env)"; [ -n "$APP_SECRET" ] || APP_SECRET="$(openssl rand -base64 48 | tr -d '\n=' | tr '+/' '-_')"
SETUP_TOKEN="$(ler SETUP_TOKEN academy.env)"; [ -n "$SETUP_TOKEN" ] || SETUP_TOKEN="$(openssl rand -hex 24)"
GERENCIADAS='^(ACADEMY_DOMINIO|ACADEMY_DB_PASSWORD|NODE_ENV|HOST|PORT|APP_ORIGIN|TRUST_PROXY|DATABASE_URL|APP_SECRET|DATA_DIR|STORAGE_DRIVER|DOCX_CONVERSION|LOG_LEVEL|SETUP_TOKEN|CRM_URL|CRM_ACADEMY_SECRET)='
EXTRAS=""
[ -f academy.env ] && EXTRAS="$(grep -vE "$GERENCIADAS" academy.env | grep -E '^[A-Z_][A-Z0-9_]*=' || true)"

umask 077
cat > academy-db.env <<EOF
# Banco da Vero Academy (gerado pelo instalador da Academy). NÃO publique este arquivo.
POSTGRES_DB=academy
POSTGRES_USER=academy
POSTGRES_PASSWORD=$DB_SENHA
TZ=America/Sao_Paulo
EOF
cat > academy.env <<EOF
# Vero Academy nesta VPS (gerado por deploy/vps/instalar.sh da Academy). NÃO publique este arquivo.
# Para mudar algo, rode o instalador de novo; variáveis extras (ex.: SMTP_HOST=...) no fim deste arquivo são mantidas.
ACADEMY_DOMINIO=$DOMINIO
ACADEMY_DB_PASSWORD=$DB_SENHA
NODE_ENV=production
HOST=0.0.0.0
PORT=3001
APP_ORIGIN=https://$DOMINIO
TRUST_PROXY=true
DATABASE_URL=postgresql://academy:$DB_SENHA@academy-db:5432/academy
APP_SECRET=$APP_SECRET
DATA_DIR=/data
STORAGE_DRIVER=local
DOCX_CONVERSION=false
LOG_LEVEL=info
SETUP_TOKEN=$SETUP_TOKEN
CRM_URL=$CRM_URL
CRM_ACADEMY_SECRET=$CRM_ACADEMY_SECRET
EOF
[ -n "$EXTRAS" ] && printf '%s\n' "$EXTRAS" >> academy.env
umask 022

# Caminho fixo até o CRM (redes de VPS que não alcançam o endereço normal da Vercel; ver o instalador do conector)
CRM_IP_FIXO="$(ler CRM_IP_FIXO crm.env)"
CRM_HOST="$(printf '%s' "$CRM_URL" | sed -E 's#^https?://##; s#/.*$##; s#:.*$##')"
cat > docker-compose.academy.yml <<EOF
# Vero Academy junto do conector (docker-compose.yml). Gerado pelo instalador da Academy (rode-o de novo em vez de editar).
services:
  academy-db:
    image: $PG_IMAGEM
    restart: always
    env_file: academy-db.env
    command: ["postgres", "-c", "max_connections=30", "-c", "shared_buffers=32MB", "-c", "work_mem=4MB",
              "-c", "maintenance_work_mem=32MB", "-c", "effective_cache_size=128MB"]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U academy -d academy"]
      interval: 5s
      timeout: 5s
      retries: 30
    volumes:
      - academy_db:/var/lib/postgresql/data
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"

  academy:
    image: $NODE_IMAGEM
    restart: always
    depends_on:
      academy-db:
        condition: service_healthy
    working_dir: /app
    command: ["node", "dist/server/server/index.js"]
    env_file: academy.env
    environment:
      NODE_OPTIONS: "--max-old-space-size=512"
      TZ: America/Sao_Paulo
    volumes:
      - $APP_DIR:/app:ro
      - academy_data:/data
    expose:
      - "3001"
$([ -n "$CRM_IP_FIXO" ] && [ -n "$CRM_HOST" ] && printf '    extra_hosts:\n      - "%s:%s"\n' "$CRM_HOST" "$CRM_IP_FIXO")
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"

volumes:
  academy_db:
  academy_data:
EOF

# ---------------------------------------------------------------- programas
etapa "Baixando o Node.js 22 e o PostgreSQL 16 (alguns minutos na primeira vez)"
baixar() { # imagem; tenta de novo e usa o espelho do Google se o Docker Hub não responder
  docker image inspect "$1" >/dev/null 2>&1 && return 0
  local t
  for t in 1 2 3; do
    docker pull -q "$1" >/dev/null 2>&1 && return 0
    if docker pull -q "mirror.gcr.io/library/$1" >/dev/null 2>&1; then docker tag "mirror.gcr.io/library/$1" "$1"; return 0; fi
    [ "$t" = 3 ] || { echo "O download falhou; tentando de novo em 20 segundos ($t de 3)..."; sleep 20; }
  done
  return 1
}
baixar "$NODE_IMAGEM" || falha "não foi possível baixar o Node.js. Rode o instalador de novo em alguns minutos."
baixar "$PG_IMAGEM" || falha "não foi possível baixar o PostgreSQL. Rode o instalador de novo em alguns minutos."

etapa "Compilando a Academy (5 a 15 minutos numa VPS pequena; a tela fica parada, é normal)"
docker run --rm -v "$APP_DIR":/app -w /app -e NODE_OPTIONS=--max-old-space-size=1536 "$NODE_IMAGEM" \
  sh -c "npm ci --include=dev --no-audit --no-fund --loglevel=error && npx vite build --logLevel warn && npx tsc -p tsconfig.server.json" \
  || falha "a compilação falhou. Veja as mensagens acima; se for falta de memória, aumente a memória da VPS e rode de novo."
chmod -R a+rX "$APP_DIR"

# ---------------------------------------------------------------- Caddy e Docker Compose do conector (com cópia de segurança)
etapa "Ligando a Academy ao Caddy do conector (https://$DOMINIO)"
AGORA="$(date +%Y%m%d-%H%M%S)"
cp -p Caddyfile "Caddyfile.antes-da-academy-$AGORA"
cp -p .env ".env.antes-da-academy-$AGORA"
voltar() {
  cp -p "Caddyfile.antes-da-academy-$AGORA" Caddyfile
  cp -p ".env.antes-da-academy-$AGORA" .env
  falha "$1 Os arquivos do conector voltaram como estavam; o WhatsApp continua funcionando."
}
if ! grep -qE "^$(printf '%s' "$DOMINIO" | sed 's/\./\\./g') \{" Caddyfile; then
  cat >> Caddyfile <<EOF

# Vero Academy (treinamentos, aberta pelo menu Treinamentos do CRM)
$DOMINIO {
	encode gzip
	request_body {
		max_size 120MB
	}
	reverse_proxy academy:3001
}
EOF
fi
ARQS="$(ler COMPOSE_FILE)"
[ -n "$ARQS" ] || ARQS="docker-compose.yml"
case ":$ARQS:" in
  *:docker-compose.academy.yml:*) ;;
  *:docker-compose.crm.yml:*) ARQS="${ARQS/docker-compose.crm.yml/docker-compose.academy.yml:docker-compose.crm.yml}" ;;
  *) ARQS="$ARQS:docker-compose.academy.yml" ;;
esac
if grep -q '^COMPOSE_FILE=' .env; then
  sed -i "s#^COMPOSE_FILE=.*#COMPOSE_FILE=$ARQS#" .env
else
  echo "COMPOSE_FILE=$ARQS" >> .env
fi
docker compose config -q >/dev/null 2>&1 || voltar "a configuração do Docker Compose não validou."
# O Caddy do conector lê ./Caddyfile direto: confere o arquivo novo dentro dele antes de recarregar
docker compose exec -T caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 \
  || docker compose run --rm --no-deps -T --entrypoint caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 \
  || voltar "o Caddyfile não validou."
# Cópias iguais aos arquivos atuais (nada mudou nesta execução) não precisam ficar
cmp -s Caddyfile "Caddyfile.antes-da-academy-$AGORA" && cmp -s .env ".env.antes-da-academy-$AGORA" \
  && rm -f "Caddyfile.antes-da-academy-$AGORA" ".env.antes-da-academy-$AGORA"

etapa "Subindo a Academy"
# O Caddy (e com ele o WhatsApp) fica de pé mesmo se a Academy não subir: ela sobe à parte, e o Caddy só recarrega
docker compose up -d --no-deps caddy >/dev/null 2>&1 || true
ACADEMY_SUBIU=1
docker compose up -d academy-db academy || ACADEMY_SUBIU=0
docker compose up -d --no-deps caddy >/dev/null 2>&1 || true
docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 \
  || docker compose restart caddy >/dev/null 2>&1 || true
[ "$ACADEMY_SUBIU" = 1 ] || aviso "a Academy não subiu (o WhatsApp continua no ar). Veja: vero-academy registros"

if [ -n "${BOOTSTRAP_ADMIN_EMAIL:-}" ] && [ -n "${BOOTSTRAP_ADMIN_PASSWORD:-}" ]; then
  docker compose exec -T -e BOOTSTRAP_ADMIN_EMAIL="$BOOTSTRAP_ADMIN_EMAIL" -e BOOTSTRAP_ADMIN_PASSWORD="$BOOTSTRAP_ADMIN_PASSWORD" \
    -e BOOTSTRAP_ADMIN_NAME="${BOOTSTRAP_ADMIN_NAME:-}" academy node dist/server/server/scripts/bootstrap-admin.js || true
fi

# ---------------------------------------------------------------- backup diário e atalhos
mkdir -p "$BACKUP_DIR" && chmod 750 "$BACKUP_DIR"
cat > /etc/cron.d/vero-academy-backup <<EOF
# Backup diário da Vero Academy (banco e arquivos enviados)
17 3 * * * root bash $APP_DIR/deploy/vps/backup.sh >> /var/log/vero-academy-backup.log 2>&1
EOF
cat > /usr/local/bin/vero-academy <<EOF
#!/usr/bin/env bash
# Atalhos da Vero Academy (na mesma VPS do conector do WhatsApp)
cd "$PASTA" || exit 1
case "\${1:-situacao}" in
  situacao|status) docker compose ps academy academy-db; echo; free -m ;;
  registros|logs) docker compose logs --tail=200 -f academy ;;
  reiniciar) docker compose restart academy ;;
  backup) bash "$APP_DIR/deploy/vps/backup.sh" ;;
  atualizar) bash "$APP_DIR/deploy/vps/atualizar.sh" ;;
  religar) bash "$APP_DIR/deploy/vps/instalar.sh" ;;
  dados) echo "Cadastre na Vercel do CRM (Settings > Environment Variables) e faça Redeploy:"
         echo "ACADEMY_URL=https://\$(grep -m1 '^ACADEMY_DOMINIO=' academy.env | cut -d= -f2-)"
         grep -m1 '^CRM_ACADEMY_SECRET=' academy.env ;;
  diagnostico) docker compose exec -T academy node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>r.text()).then(t=>console.log(t))" ;;
  *) echo "Uso: vero-academy situacao | registros | reiniciar | backup | atualizar | religar | dados | diagnostico" ;;
esac
EOF
chmod 755 /usr/local/bin/vero-academy

# ---------------------------------------------------------------- conferência
etapa "Aguardando a Academy iniciar (até 3 minutos)"
SAUDE=""
for _ in $(seq 1 36); do
  SAUDE="$(docker compose exec -T academy node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>r.text()).then(t=>console.log(t)).catch(()=>process.exit(1))" 2>/dev/null || true)"
  [ -n "$SAUDE" ] && break
  sleep 5
done
HTTPS_OK=0
for _ in $(seq 1 24); do
  if curl -fsS -o /dev/null --noproxy '*' --max-time 8 --resolve "$DOMINIO:443:127.0.0.1" "https://$DOMINIO/api/health" 2>/dev/null; then HTTPS_OK=1; break; fi
  sleep 5
done

echo
echo "=================================================================================="
if [ -n "$SAUDE" ]; then echo " Vero Academy no ar, junto do conector do WhatsApp."; else echo " A Academy subiu, mas ainda não respondeu. Veja: vero-academy registros"; fi
[ -n "$SAUDE" ] && echo " Diagnóstico: $SAUDE"
if [ "$HTTPS_OK" = 1 ]; then
  echo " Endereço: https://$DOMINIO"
else
  echo " https://$DOMINIO ainda não respondeu: confira se o registro A do DNS aponta para ${IP:-o IP desta VPS}."
  echo " O HTTPS sai sozinho quando o DNS propagar (não precisa rodar de novo)."
fi
echo
if [ -n "$CRM_ACADEMY_SECRET" ]; then
  echo " Cadastre na Vercel do CRM (Settings > Environment Variables, Production) e faça Redeploy:"
  echo "   ACADEMY_URL=https://$DOMINIO"
  echo "   CRM_ACADEMY_SECRET=$CRM_ACADEMY_SECRET"
  [ "$SEGREDO_NOVO" = 1 ] && echo "   (segredo gerado agora e guardado nesta VPS; para ver de novo: vero-academy dados)"
fi
echo " Primeiro acesso: pelo menu Treinamentos do CRM (o primeiro administrador do CRM vira administrador da Academy)."
echo " Atalhos: vero-academy situacao | registros | reiniciar | backup | atualizar | religar | dados | diagnostico"
echo " Backups: $BACKUP_DIR (todo dia às 3h17)."
[ -f "Caddyfile.antes-da-academy-$AGORA" ] && echo " Cópia dos arquivos do conector antes desta instalação: $PASTA/*.antes-da-academy-$AGORA"
echo "=================================================================================="
