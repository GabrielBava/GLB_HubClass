import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { safeEqual } from "../lib/crypto.js";
import { HttpError, notFound } from "../lib/errors.js";
import { audit, requireRole } from "../lib/http.js";
import { crmKey } from "../services/crm-sso.js";
import { CrmPersonSchema, pullFromCrm, syncCrmPerson } from "../services/crm-sync.js";

/**
 * Cadastro espelhado do CRM (ver services/crm-sync.ts):
 * - POST /api/integracoes/crm/usuarios: o CRM avisa na hora quem mudou (perfil, equipe, liderança, cargo, desativação);
 * - POST /api/admin/crm/sincronizar: o administrador confere todo mundo com o CRM (botão em Usuários).
 * A conferência completa também roda sozinha a cada 6 horas (services/maintenance.ts e /api/cron/maintenance).
 */
export async function crmIntegrationRoutes(app: FastifyInstance) {
  const { db, settings, config } = app.ctx;

  app.post(
    "/api/integracoes/crm/usuarios",
    { config: { public: true, allowPartial: true, serverToServer: true, rateLimit: { max: 60, timeWindow: "1 minute" } }, bodyLimit: 2 * 1024 * 1024 },
    async (req) => {
      if (!config.crmSso) throw notFound();
      const expected = `Bearer ${crmKey(config.crmSso.secret, "sync").toString("base64url")}`;
      if (!safeEqual(String(req.headers.authorization ?? ""), expected)) throw new HttpError(401, "unauthorized", "Credencial do CRM inválida.");
      const body = z.object({ users: z.array(z.unknown()).max(500) }).safeParse(req.body);
      if (!body.success) throw new HttpError(400, "invalid_body", "Lista de usuários inválida.");
      const { approvalRequired } = await settings.get("onboarding");
      const results: { crm_user_id: string; outcome: string }[] = [];
      for (const raw of body.data.users) {
        const p = CrmPersonSchema.safeParse(raw);
        if (!p.success) continue;
        const r = await syncCrmPerson(db, p.data, { approvalRequired });
        results.push({ crm_user_id: p.data.crm_user_id, outcome: r.outcome });
        if (r.user && r.outcome !== "unchanged" && r.outcome !== "skipped") {
          await audit(req, r.outcome === "deactivated" ? "user.deactivated_from_crm" : r.outcome === "created" ? "user.created_from_crm" : "user.updated_from_crm", {
            actorEmail: "crm",
            targetType: "user",
            targetId: r.user.id,
            metadata: { via: "crm_sync", outcome: r.outcome, changed: r.changed },
          });
        }
      }
      return { ok: true, results };
    },
  );

  app.post("/api/admin/crm/sincronizar", async (req) => {
    requireRole(req, "admin");
    if (!config.crmSso || !config.crmUrl) throw new HttpError(409, "crm_sync_off", "A ligação com o CRM não está configurada (CRM_URL e CRM_ACADEMY_SECRET).");
    const { approvalRequired } = await settings.get("onboarding");
    let summary;
    try {
      summary = await pullFromCrm(db, config.crmUrl, config.crmSso.secret, { approvalRequired });
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, "falha ao conferir os usuários com o CRM");
      throw new HttpError(502, "crm_unavailable", "Não foi possível falar com o CRM agora. Tente de novo em alguns minutos.");
    }
    await audit(req, "users.synced_from_crm", { metadata: { ...summary } });
    return { ok: true, summary };
  });
}
