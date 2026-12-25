#!/usr/bin/env bash
# Vero Academy — backup do banco PostgreSQL e dos arquivos enviados (apostilas, capas, anexos).
# Roda todo dia pelo cron (/etc/cron.d/vero-academy-backup) e guarda 14 dias em /var/backups/vero-academy.
# Para copiar os backups para fora da VPS (recomendado), baixe a pasta periodicamente (ex.: scp ou rsync).
set -euo pipefail
# Os backups têm dados pessoais e de aprendizagem: só o root lê
umask 077
BACKUP_DIR=/var/backups/vero-academy
DATA_DIR=/var/lib/vero-academy
DIAS="${DIAS:-14}"
DATA="$(date +%Y%m%d-%H%M)"
PASTA="${VERO_PASTA:-/opt/vero-whatsapp}"
mkdir -p "$BACKUP_DIR"
chmod 750 "$BACKUP_DIR"
if [ -f "$PASTA/docker-compose.academy.yml" ]; then
  # Academy junto do conector do WhatsApp (Docker): banco no contêiner academy-db, arquivos no volume da Academy
  cd "$PASTA"
  docker compose exec -T academy-db pg_dump -U academy --format=custom academy > "$BACKUP_DIR/banco-$DATA.dump"
  docker compose exec -T academy tar -C /data -czf - . > "$BACKUP_DIR/arquivos-$DATA.tar.gz"
else
  # O arquivo é gravado pelo root (o script roda como root); só o pg_dump roda como postgres.
  # shellcheck disable=SC2024
  sudo -u postgres pg_dump --format=custom academy > "$BACKUP_DIR/banco-$DATA.dump"
  tar -C "$DATA_DIR" -czf "$BACKUP_DIR/arquivos-$DATA.tar.gz" .
fi
find "$BACKUP_DIR" -type f \( -name 'banco-*.dump' -o -name 'arquivos-*.tar.gz' \) -mtime +"$DIAS" -delete
echo "$(date '+%F %T') backup concluído: banco-$DATA.dump e arquivos-$DATA.tar.gz"
