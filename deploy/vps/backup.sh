#!/usr/bin/env bash
# Vero Academy — backup do banco PostgreSQL e dos arquivos enviados (apostilas, capas, anexos).
# Roda todo dia pelo cron (/etc/cron.d/vero-academy-backup) e guarda 14 dias em /var/backups/vero-academy.
# Para copiar os backups para fora da VPS (recomendado), baixe a pasta periodicamente (ex.: scp ou rsync).
set -euo pipefail
BACKUP_DIR=/var/backups/vero-academy
DATA_DIR=/var/lib/vero-academy
DIAS="${DIAS:-14}"
DATA="$(date +%Y%m%d-%H%M)"
mkdir -p "$BACKUP_DIR"
chmod 750 "$BACKUP_DIR"
# O arquivo é gravado pelo root (o script roda como root); só o pg_dump roda como postgres.
# shellcheck disable=SC2024
sudo -u postgres pg_dump --format=custom academy > "$BACKUP_DIR/banco-$DATA.dump"
tar -C "$DATA_DIR" -czf "$BACKUP_DIR/arquivos-$DATA.tar.gz" .
find "$BACKUP_DIR" -type f \( -name 'banco-*.dump' -o -name 'arquivos-*.tar.gz' \) -mtime +"$DIAS" -delete
echo "$(date '+%F %T') backup concluído: banco-$DATA.dump e arquivos-$DATA.tar.gz"
