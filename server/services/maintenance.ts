import { and, lt, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { DB } from "../db/client.js";
import { auditLogs, notifications, readingSessions, sessions, ssoTokens } from "../db/schema.js";
import { pullFromCrm } from "./crm-sync.js";
import { applyDueOffboardings } from "./offboarding.js";

const DAY = 86_400_000;

/**
 * Política de retenção: remove sessões encerradas, sessões de leitura e notificações antigas,
 * e registros de auditoria além do prazo configurado (a exclusão de auditoria só é aceita
 * por esta rotina, que habilita a variável de sessão exigida pelo gatilho do banco).
 */
export async function applyRetention(db: DB, privacy: { auditRetentionDays: number; readingSessionRetentionDays: number; notificationRetentionDays: number }) {
  const now = Date.now();
  const expiredSessions = await db.delete(sessions).where(lt(sessions.expiresAt, new Date(now - 30 * DAY))).returning({ id: sessions.id });
  // Tokens do login único já vencidos não precisam mais ser lembrados (vencidos, são recusados de qualquer forma).
  await db.delete(ssoTokens).where(lt(ssoTokens.expiresAt, new Date(now - DAY)));
  const oldReading = await db
    .delete(readingSessions)
    .where(lt(readingSessions.startedAt, new Date(now - privacy.readingSessionRetentionDays * DAY)))
    .returning({ id: readingSessions.id });
  const oldNotifications = await db
    .delete(notifications)
    .where(lt(notifications.createdAt, new Date(now - privacy.notificationRetentionDays * DAY)))
    .returning({ id: notifications.id });
  const audit = await db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('lifeclass.audit_purge', 'on', true)`);
    return tx.delete(auditLogs).where(and(lt(auditLogs.at, new Date(now - privacy.auditRetentionDays * DAY)))).returning({ id: auditLogs.id });
  });
  return { sessions: expiredSessions.length, readingSessions: oldReading.length, notifications: oldNotifications.length, auditLogs: audit.length };
}

/** Rotinas periódicas em processo (uma vez por dia). */
export function startMaintenance(app: FastifyInstance) {
  const run = async () => {
    try {
      const privacy = await app.ctx.settings.get("privacy");
      const result = await applyRetention(app.ctx.db, privacy);
      app.log.info({ result }, "retenção de dados aplicada");
    } catch (err) {
      app.log.error({ err }, "falha na rotina de retenção");
    }
  };
  const timer = setInterval(run, DAY);
  timer.unref();
  setTimeout(run, 60_000).unref();
  // Desligamentos agendados: verificados a cada 10 minutos (login e sessões já recusam no horário exato).
  const offboard = setInterval(() => {
    applyDueOffboardings(app.ctx.db)
      .then((n) => n && app.log.info({ n }, "desligamentos agendados executados"))
      .catch((err) => app.log.error({ err }, "falha ao executar desligamentos agendados"));
  }, 10 * 60_000);
  offboard.unref();
  // Conferência com o CRM a cada 6 horas (o CRM também avisa na hora; isto cobre avisos perdidos)
  const { config } = app.ctx;
  const crm = config.crmSso && config.crmUrl ? { url: config.crmUrl, secret: config.crmSso.secret } : null;
  const crmRun = async () => {
    if (!crm) return;
    try {
      const { approvalRequired } = await app.ctx.settings.get("onboarding");
      const summary = await pullFromCrm(app.ctx.db, crm.url, crm.secret, { approvalRequired });
      app.log.info({ summary }, "usuários conferidos com o CRM");
    } catch (err) {
      app.log.warn({ err: (err as Error).message }, "não foi possível conferir os usuários com o CRM");
    }
  };
  const crmTimer = setInterval(crmRun, 6 * 3_600_000);
  crmTimer.unref();
  setTimeout(crmRun, 2 * 60_000).unref();
  app.addHook("onClose", async () => {
    clearInterval(timer);
    clearInterval(offboard);
    clearInterval(crmTimer);
  });
}
