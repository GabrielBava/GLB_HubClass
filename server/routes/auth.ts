import { and, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { createSession, MFA_REQUIRED_ROLES, revokeSession, revokeUserSessions, SESSION_STATUSES, sessionCookieName } from "../auth/sessions.js";
import { dummyVerify, hashPassword, passwordProblems, verifyPassword } from "../auth/password.js";
import { generateMfaSecret, generateRecoveryCodes, hashRecoveryCode, mfaEnrollmentData, verifyTotp } from "../auth/mfa.js";
import { consumeToken, findValidToken, issueAuthToken } from "../auth/tokens.js";
import { authTokens, mfaRecoveryCodes, passwordHistory, sessions, ssoTokens, users } from "../db/schema.js";
import { badRequest, forbidden, HttpError, notFound, unauthorized } from "../lib/errors.js";
import { audit, currentUser } from "../lib/http.js";
import { parse } from "../lib/validate.js";
import { resetEmail } from "../services/emails.js";
import { checkCrmLogin, roleFromCrm, type CrmCheck, type CrmUser } from "../services/crm.js";
import { safeNextPath, verifyCrmSsoToken } from "../services/crm-sso.js";
import { applyCrmProfile, findCrmUser, lockedByCrm, reactivateFromCrm } from "../services/crm-sync.js";
import { buildMe } from "../services/me.js";
import { notifyMany } from "../services/notifications.js";
import { executeOffboarding, offboardingDue } from "../services/offboarding.js";
import { sha256 } from "../lib/crypto.js";

const INVALID_LOGIN = "E-mail ou senha inválidos.";
const LOCKED_LOGIN = "Acesso temporariamente bloqueado por excesso de tentativas. Aguarde alguns minutos ou use “Esqueceu sua senha?”.";
const CRM_UNAVAILABLE = "Não foi possível confirmar sua senha com o CRM agora. Tente novamente em instantes.";
// Acesso só pelo CRM: a mesma mensagem para qualquer recusa (não revela quem é administrador).
const CRM_ONLY_LOGIN = "Entre pelo menu Treinamentos do CRM. Aqui, o acesso com e-mail e senha é só para administradores.";

const emailSchema = z.string().trim().toLowerCase().email("Informe um e-mail válido.").max(254);

// Contador em memória para e-mails inexistentes: o bloqueio se comporta igual ao de contas reais,
// para que a resposta não revele quais e-mails estão cadastrados.
const ghostFailures = new Map<string, { count: number; until: number }>();

export async function authRoutes(app: FastifyInstance) {
  const { db, config, settings, secrets, mailer } = app.ctx;
  const cookieName = sessionCookieName(config.cookieSecure);

  async function startSession(req: FastifyRequest, reply: FastifyReply, user: typeof users.$inferSelect, mfaVerified: boolean) {
    const security = await settings.get("security");
    const { token } = await createSession(db, {
      userId: user.id,
      ip: req.ip,
      userAgent: req.headers["user-agent"],
      mfaVerified,
      security,
    });
    reply.setCookie(cookieName, token, {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: "strict",
      path: "/",
      maxAge: security.sessionAbsoluteHours * 3600,
    });
    return token;
  }

  async function loginResponse(req: FastifyRequest, reply: FastifyReply, user: typeof users.$inferSelect) {
    // MFA obrigatório para administradores e líderes; para os demais, vale quando ativado voluntariamente.
    const needsMfa = MFA_REQUIRED_ROLES.includes(user.role) || user.mfaEnabled;
    await startSession(req, reply, user, !needsMfa);
    const status = !needsMfa ? "ok" : user.mfaEnabled ? "mfa_required" : "mfa_setup_required";
    return { status };
  }

  /**
   * Senha conferida pelo CRM (CRM_URL). Recusas que não são "senha errada" viram mensagens próprias;
   * a contagem de tentativas da plataforma continua valendo em todos os casos.
   */
  async function crmCheck(req: FastifyRequest, email: string, password: string): Promise<CrmCheck | null> {
    // Com o acesso só pelo CRM, a senha do CRM não abre a plataforma por fora: a entrada é o menu Treinamentos.
    if (!config.crmUrl || config.crmOnlyAccess) return null;
    const result = await checkCrmLogin(config.crmUrl, email, password);
    if (!result.ok && result.reason === "unavailable") req.log.warn({ detail: result.detail }, "CRM indisponível para conferir o login");
    return result;
  }

  function crmRefusal(result: CrmCheck | null): HttpError | null {
    if (!result || result.ok || result.reason === "invalid") return null;
    if (result.reason === "locked") return new HttpError(429, "locked", "O CRM bloqueou novas tentativas para este e-mail. Aguarde alguns minutos e tente novamente.");
    if (result.reason === "must_change_password") return new HttpError(403, "crm_password_change", "Sua senha do CRM é provisória. Troque-a no CRM e depois entre aqui com a nova senha.");
    return new HttpError(503, "crm_unavailable", CRM_UNAVAILABLE);
  }

  /** Primeiro login de quem tem conta no CRM e ainda não na plataforma: cria a conta com o perfil equivalente. */
  async function provisionFromCrm(req: FastifyRequest, crm: CrmUser) {
    const onboarding = await settings.get("onboarding");
    const role = roleFromCrm(crm.crmRole);
    const status = onboarding.approvalRequired ? "pending_approval" : "active";
    const [created] = await db
      .insert(users)
      .values({ name: crm.name, email: crm.email, role, status, approvalRequired: onboarding.approvalRequired, lastLoginAt: new Date() })
      .onConflictDoNothing()
      .returning();
    if (!created) {
      // Criada em paralelo por outra requisição: usa a conta existente.
      const [existing] = await db.select().from(users).where(sql`lower(${users.email}) = ${crm.email}`).limit(1);
      if (!existing || !SESSION_STATUSES.includes(existing.status)) throw new HttpError(401, "invalid_credentials", INVALID_LOGIN);
      return existing;
    }
    await audit(req, "user.created_from_crm", {
      actorId: created.id,
      actorEmail: created.email,
      targetType: "user",
      targetId: created.id,
      metadata: { crmRole: crm.crmRole, role, awaitingApproval: status === "pending_approval" },
    });
    if (status === "pending_approval") await notifyPendingApproval(created, "entrou pela primeira vez com o login do CRM");
    return created;
  }

  async function notifyPendingApproval(user: typeof users.$inferSelect, what: string) {
    const admins = await db.select({ id: users.id }).from(users).where(and(eq(users.role, "admin"), eq(users.status, "active")));
    await notifyMany(
      app.ctx,
      admins.map((a) => a.id),
      {
        type: "access_pending",
        title: "Acesso aguardando liberação",
        body: `${user.name} ${what} e aguarda a sua liberação.`,
        link: `/admin/usuarios/${user.id}`,
        dedupeKey: `access-pending:${user.id}`,
      },
    );
  }

  app.get("/api/auth/me", { config: { public: true, allowPartial: true } }, async (req) => {
    if (!req.auth) return { authenticated: false };
    return buildMe(app.ctx, req.auth);
  });

  app.post(
    "/api/auth/login",
    { config: { public: true, allowPartial: true, rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const body = parse(z.object({ email: emailSchema, password: z.string().min(1).max(200) }), req.body);
      const security = await settings.get("security");
      const now = Date.now();

      const [user] = await db.select().from(users).where(sql`lower(${users.email}) = ${body.email}`).limit(1);
      if (!user) {
        const key = sha256(body.email);
        const ghost = ghostFailures.get(key) ?? { count: 0, until: 0 };
        if (ghost.until > now) throw new HttpError(429, "locked", LOCKED_LOGIN);
        // Sem conta na plataforma: com o CRM ligado, o mesmo e-mail e senha do CRM criam a conta no primeiro login.
        const crm = await crmCheck(req, body.email, body.password);
        if (crm?.ok) {
          const created = await provisionFromCrm(req, crm.user);
          await audit(req, "auth.login", { actorId: created.id, actorEmail: created.email, metadata: { via: "crm" } });
          return loginResponse(req, reply, created);
        }
        if (!crm) await dummyVerify(body.password);
        ghost.count++;
        if (ghost.count >= security.maxFailedLogins) Object.assign(ghost, { count: 0, until: now + security.lockoutMinutes * 60_000 });
        ghostFailures.set(key, ghost);
        if (ghostFailures.size > 10_000) ghostFailures.clear();
        await audit(req, "auth.login", { outcome: "failure", actorEmail: body.email, metadata: { reason: crm && !crm.ok && crm.reason !== "invalid" ? `crm_${crm.reason}` : "unknown_email" } });
        throw crmRefusal(crm) ?? new HttpError(401, "invalid_credentials", config.crmOnlyAccess ? CRM_ONLY_LOGIN : INVALID_LOGIN);
      }

      if (user.lockedUntil && user.lockedUntil.getTime() > now) {
        await audit(req, "auth.login", { outcome: "denied", actorId: user.id, actorEmail: user.email, metadata: { reason: "locked" } });
        throw new HttpError(429, "locked", LOCKED_LOGIN);
      }

      // Desligamento agendado que venceu: executa agora e recusa o acesso (a rotina periódica faria o mesmo).
      if (offboardingDue(user, now)) {
        await executeOffboarding(db, user.id, { by: user.offboardedBy, reason: user.offboardReason, at: user.offboardAt! });
        await audit(req, "user.offboarded", { targetType: "user", targetId: user.id, metadata: { scheduled: true, trigger: "login" } });
        user.status = "inactive";
      }

      const validLocal = user.passwordHash ? await verifyPassword(user.passwordHash, body.password) : await dummyVerify(body.password);
      // Senha da plataforma não confere: com o CRM ligado, vale também a senha do CRM (contas desligadas continuam recusadas).
      const crm = !validLocal && user.status !== "inactive" ? await crmCheck(req, body.email, body.password) : null;
      const viaCrm = !!crm?.ok;
      const valid = validLocal || viaCrm;
      // Convite ainda não ativado: o login pelo CRM ativa a conta (como a ativação pelo link do convite).
      const canSignIn = SESSION_STATUSES.includes(user.status) || (viaCrm && user.status === "invited");
      // Acesso só pelo CRM: e-mail e senha valem apenas para administradores (entrada de emergência, com MFA).
      const allowedHere = !config.crmOnlyAccess || user.role === "admin";
      if (!valid || !canSignIn || !allowedHere) {
        if (canSignIn && !valid) {
          const failed = user.failedLoginCount + 1;
          const lock = failed >= security.maxFailedLogins;
          await db
            .update(users)
            .set({ failedLoginCount: lock ? 0 : failed, lockedUntil: lock ? new Date(now + security.lockoutMinutes * 60_000) : user.lockedUntil })
            .where(eq(users.id, user.id));
          if (lock) await audit(req, "auth.lockout", { outcome: "denied", actorId: user.id, actorEmail: user.email });
        }
        await audit(req, "auth.login", {
          outcome: "failure",
          actorId: user.id,
          actorEmail: user.email,
          metadata: { reason: !canSignIn ? `status_${user.status}` : !valid ? (crm && !crm.ok && crm.reason !== "invalid" ? `crm_${crm.reason}` : "bad_password") : "crm_only_access" },
        });
        throw (canSignIn ? crmRefusal(crm) : null) ?? new HttpError(401, "invalid_credentials", config.crmOnlyAccess ? CRM_ONLY_LOGIN : INVALID_LOGIN);
      }

      let signedIn = user;
      if (viaCrm && user.status === "invited") {
        const status = user.approvalRequired ? "pending_approval" : "active";
        [signedIn] = await db.update(users).set({ status, failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, user.id)).returning();
        await audit(req, "auth.invite.accepted", { actorId: user.id, actorEmail: user.email, metadata: { via: "crm", awaitingApproval: status === "pending_approval" } });
        if (status === "pending_approval") await notifyPendingApproval(user, "ativou o acesso com o login do CRM");
      } else {
        await db.update(users).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, user.id));
      }
      await audit(req, "auth.login", { actorId: user.id, actorEmail: user.email, metadata: viaCrm ? { via: "crm" } : undefined });
      return loginResponse(req, reply, signedIn!);
    },
  );

  /**
   * Login único pelo menu Treinamentos do CRM: o CRM assina um token de 60 segundos com quem está logado lá.
   * Vale uma vez só; cria a conta no primeiro acesso (perfil equivalente) e respeita desligamentos e o MFA.
   * Qualquer recusa volta para a tela de entrada com o motivo, sem nova tentativa automática (evita laços).
   */
  app.get(
    "/api/auth/crm-sso",
    { config: { public: true, allowPartial: true, rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const q = req.query as { token?: unknown; next?: unknown };
      const next = safeNextPath(q.next);
      reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer");
      const fail = async (motivo: string, metadata: Record<string, unknown> = {}, actor: { actorId?: string; actorEmail?: string } = {}) => {
        await audit(req, "auth.login", { outcome: "failure", ...actor, metadata: { via: "crm_sso", reason: motivo, ...metadata } });
        return reply.redirect(`/entrar?sso=${motivo}`, 302);
      };
      if (!config.crmSso) return fail("desligado");
      const check = verifyCrmSsoToken(typeof q.token === "string" ? q.token : "", config.crmSso.secret);
      if (!check.ok) return fail(check.reason === "expired" ? "expirado" : "invalido", { detail: check.reason });
      const c = check.claims;
      const [fresh] = await db.insert(ssoTokens).values({ jti: c.jti, expiresAt: new Date(c.exp * 1000) }).onConflictDoNothing().returning({ jti: ssoTokens.jti });
      if (!fresh) return fail("reutilizado", {}, { actorEmail: c.email });

      let user = await findCrmUser(db, c.sub, c.email);
      if (user && offboardingDue(user, Date.now())) {
        await executeOffboarding(db, user.id, { by: user.offboardedBy, reason: user.offboardReason, at: user.offboardAt! });
        await audit(req, "user.offboarded", { targetType: "user", targetId: user.id, metadata: { scheduled: true, trigger: "login" } });
        user.status = "inactive";
      }
      if (!user) {
        user = await provisionFromCrm(req, { name: c.name, email: c.email, crmRole: c.role, jobTitle: c.job_title ?? null });
      } else if (user.status === "invited") {
        const status = user.approvalRequired ? "pending_approval" : "active";
        [user] = await db.update(users).set({ status }).where(eq(users.id, user.id)).returning();
        await audit(req, "auth.invite.accepted", { actorId: user!.id, actorEmail: user!.email, metadata: { via: "crm_sso", awaitingApproval: status === "pending_approval" } });
        if (status === "pending_approval") await notifyPendingApproval(user!, "ativou o acesso pelo menu Treinamentos do CRM");
      } else if (lockedByCrm(user)) {
        // Desativada pelo CRM e reativada lá (o CRM só abre a Academy para quem está ativo)
        user = await reactivateFromCrm(db, user);
        await audit(req, "user.reactivated_from_crm", { actorId: user.id, actorEmail: user.email, targetType: "user", targetId: user.id });
      }
      if (!SESSION_STATUSES.includes(user!.status)) return fail("sem_acesso", { status: user!.status }, { actorId: user!.id, actorEmail: user!.email });

      // Perfil, equipe, liderança e cargo seguem o CRM a cada entrada
      const synced = await applyCrmProfile(db, user!, {
        crmUserId: c.sub,
        email: c.email,
        name: c.name,
        role: c.role,
        jobTitle: c.job_title ?? null,
        team: c.team,
        leads: c.leads,
      });
      user = synced.user;
      if (synced.changed.length) {
        await audit(req, "user.updated_from_crm", { actorId: user.id, actorEmail: user.email, targetType: "user", targetId: user.id, metadata: { changed: synced.changed } });
      }

      // Outra pessoa já logada neste navegador: encerra aquela sessão antes de abrir a nova.
      if (req.auth) await revokeSession(db, req.auth.session.id, "sso_switch");
      await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user!.id));
      await audit(req, "auth.login", { actorId: user!.id, actorEmail: user!.email, metadata: { via: "crm_sso", crmRole: c.role } });
      const { status } = await loginResponse(req, reply, user!);
      const target =
        status === "ok"
          ? next
          : `/entrar/${status === "mfa_required" ? "verificacao" : "configurar-mfa"}?next=${encodeURIComponent(next)}`;
      return reply.redirect(target, 302);
    },
  );

  app.post("/api/auth/logout", { config: { public: true, allowPartial: true } }, async (req, reply) => {
    if (req.auth) {
      await revokeSession(db, req.auth.session.id, "logout");
      await audit(req, "auth.logout");
    }
    reply.clearCookie(cookieName, { path: "/" });
    return { ok: true };
  });

  app.post("/api/auth/logout-all", async (req, reply) => {
    const user = currentUser(req);
    const count = await revokeUserSessions(db, user.id, "logout_all");
    await audit(req, "auth.logout_all", { metadata: { sessions: count } });
    reply.clearCookie(cookieName, { path: "/" });
    return { ok: true, revoked: count };
  });

  // -------------------------------------------------------------------------
  // MFA (TOTP)
  // -------------------------------------------------------------------------
  async function loadUser(id: string) {
    const [u] = await db.select().from(users).where(eq(users.id, id));
    if (!u) throw unauthorized();
    return u;
  }

  /** Troca o token da sessão após elevar o nível de autenticação (evita fixação de sessão). */
  async function elevateSession(req: FastifyRequest, reply: FastifyReply, user: typeof users.$inferSelect) {
    if (req.auth) await revokeSession(db, req.auth.session.id, "mfa_elevated");
    await startSession(req, reply, user, true);
  }

  app.post("/api/auth/mfa/setup", { config: { allowPartial: true } }, async (req) => {
    if (!req.auth) throw unauthorized();
    const user = await loadUser(req.auth.user.id);
    if (user.mfaEnabled && !req.auth.mfaSatisfied) throw forbidden("A verificação em duas etapas já está ativa. Informe o código do aplicativo.");
    const secret = generateMfaSecret();
    await db.update(users).set({ mfaPendingSecretEnc: secrets.encrypt(secret) }).where(eq(users.id, user.id));
    const branding = await settings.get("branding");
    const data = await mfaEnrollmentData(secret, user.email, branding.platformName);
    await audit(req, "auth.mfa.setup_started");
    return data;
  });

  app.post(
    "/api/auth/mfa/enable",
    { config: { allowPartial: true, rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      if (!req.auth) throw unauthorized();
      const { code } = parse(z.object({ code: z.string().trim().min(6).max(10) }), req.body);
      const user = await loadUser(req.auth.user.id);
      if (user.mfaEnabled && !req.auth.mfaSatisfied) throw forbidden();
      if (!user.mfaPendingSecretEnc) throw badRequest("Inicie a configuração novamente.");
      const secret = secrets.decrypt(user.mfaPendingSecretEnc);
      const step = verifyTotp(code, secret, null);
      if (step === null) {
        await audit(req, "auth.mfa.enable", { outcome: "failure" });
        throw badRequest("Código inválido. Confira o horário do celular e tente o código atual.");
      }
      const codes = generateRecoveryCodes();
      await db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({ mfaSecretEnc: user.mfaPendingSecretEnc, mfaPendingSecretEnc: null, mfaEnabled: true, mfaEnabledAt: new Date(), mfaLastStep: step })
          .where(eq(users.id, user.id));
        await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, user.id));
        await tx.insert(mfaRecoveryCodes).values(codes.map((c) => ({ userId: user.id, codeHash: hashRecoveryCode(c) })));
      });
      await elevateSession(req, reply, { ...user, mfaEnabled: true });
      await audit(req, "auth.mfa.enabled");
      return { recoveryCodes: codes };
    },
  );

  app.post(
    "/api/auth/mfa/verify",
    { config: { allowPartial: true, rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      if (!req.auth) throw unauthorized();
      const body = parse(
        z.object({ code: z.string().trim().max(10).optional(), recoveryCode: z.string().trim().max(20).optional() }),
        req.body,
      );
      const user = await loadUser(req.auth.user.id);
      if (!user.mfaEnabled || !user.mfaSecretEnc) throw badRequest("A verificação em duas etapas ainda não foi configurada.");
      const security = await settings.get("security");
      if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) throw new HttpError(429, "locked", LOCKED_LOGIN);

      let ok = false;
      if (body.code) {
        const step = verifyTotp(body.code, secrets.decrypt(user.mfaSecretEnc), user.mfaLastStep);
        if (step !== null) {
          ok = true;
          await db.update(users).set({ mfaLastStep: step }).where(eq(users.id, user.id));
        }
      } else if (body.recoveryCode) {
        const used = await db
          .update(mfaRecoveryCodes)
          .set({ usedAt: new Date() })
          .where(
            and(
              eq(mfaRecoveryCodes.userId, user.id),
              eq(mfaRecoveryCodes.codeHash, hashRecoveryCode(body.recoveryCode)),
              isNull(mfaRecoveryCodes.usedAt),
            ),
          )
          .returning({ id: mfaRecoveryCodes.id });
        ok = used.length === 1;
      }

      if (!ok) {
        const failed = user.failedLoginCount + 1;
        const lock = failed >= security.maxFailedLogins;
        await db
          .update(users)
          .set({ failedLoginCount: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + security.lockoutMinutes * 60_000) : null })
          .where(eq(users.id, user.id));
        if (lock) {
          await revokeSession(db, req.auth.session.id, "mfa_lockout");
          reply.clearCookie(cookieName, { path: "/" });
        }
        await audit(req, "auth.mfa.verify", { outcome: "failure" });
        throw badRequest("Código inválido.");
      }
      await db.update(users).set({ failedLoginCount: 0 }).where(eq(users.id, user.id));
      await elevateSession(req, reply, user);
      await audit(req, "auth.mfa.verify", { metadata: { method: body.code ? "totp" : "recovery_code" } });
      return { ok: true };
    },
  );

  app.post("/api/auth/mfa/recovery-codes", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req) => {
    const me = currentUser(req);
    const { code } = parse(z.object({ code: z.string().trim().min(6).max(10) }), req.body);
    const user = await loadUser(me.id);
    if (!user.mfaSecretEnc) throw badRequest("A verificação em duas etapas não está ativa.");
    const step = verifyTotp(code, secrets.decrypt(user.mfaSecretEnc), user.mfaLastStep);
    if (step === null) throw badRequest("Código inválido.");
    const codes = generateRecoveryCodes();
    await db.transaction(async (tx) => {
      await tx.update(users).set({ mfaLastStep: step }).where(eq(users.id, user.id));
      await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, user.id));
      await tx.insert(mfaRecoveryCodes).values(codes.map((c) => ({ userId: user.id, codeHash: hashRecoveryCode(c) })));
    });
    await audit(req, "auth.mfa.recovery_codes_regenerated");
    return { recoveryCodes: codes };
  });

  // -------------------------------------------------------------------------
  // Convite (primeiro acesso)
  // -------------------------------------------------------------------------
  app.get("/api/auth/invite/:token", { config: { public: true, allowPartial: true, rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req) => {
    const { token } = parse(z.object({ token: z.string().min(10).max(200) }), req.params);
    const row = await findValidToken(db, token, "invite");
    if (!row) throw notFound("Convite inválido, expirado ou já utilizado. Peça um novo convite ao administrador.");
    const [user] = await db.select().from(users).where(eq(users.id, row.userId));
    if (!user || user.status !== "invited") throw notFound("Convite inválido, expirado ou já utilizado.");
    const security = await settings.get("security");
    return {
      name: user.name,
      email: user.email,
      requiresMfa: MFA_REQUIRED_ROLES.includes(user.role),
      passwordMinLength: security.passwordMinLength,
    };
  });

  app.post(
    "/api/auth/invite/accept",
    { config: { public: true, allowPartial: true, rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const body = parse(z.object({ token: z.string().min(10).max(200), password: z.string().min(1).max(200) }), req.body);
      const row = await findValidToken(db, body.token, "invite");
      if (!row) throw notFound("Convite inválido, expirado ou já utilizado.");
      const [user] = await db.select().from(users).where(eq(users.id, row.userId));
      if (!user || user.status !== "invited") throw notFound("Convite inválido, expirado ou já utilizado.");
      const security = await settings.get("security");
      const problems = passwordProblems(body.password, { minLength: security.passwordMinLength, name: user.name, email: user.email });
      if (problems.length) throw badRequest(problems[0]!, problems.map((message) => ({ path: "password", message })));
      if (!(await consumeToken(db, row.id))) throw notFound("Convite já utilizado.");
      const hash = await hashPassword(body.password);
      // Se o administrador exigiu liberação, a pessoa conclui o primeiro acesso e aguarda; o conteúdo fica bloqueado.
      const status = user.approvalRequired ? "pending_approval" : "active";
      const [activated] = await db
        .update(users)
        .set({ passwordHash: hash, passwordChangedAt: new Date(), status, failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() })
        .where(eq(users.id, user.id))
        .returning();
      await db.insert(passwordHistory).values({ userId: user.id, hash });
      await audit(req, "auth.invite.accepted", { actorId: user.id, actorEmail: user.email, metadata: { awaitingApproval: status === "pending_approval" } });
      if (status === "pending_approval") await notifyPendingApproval(user, "concluiu a ativação do convite");
      return loginResponse(req, reply, activated!);
    },
  );

  // -------------------------------------------------------------------------
  // Recuperação de acesso
  // -------------------------------------------------------------------------
  app.post(
    "/api/auth/password/forgot",
    { config: { public: true, allowPartial: true, rateLimit: { max: 5, timeWindow: "1 minute" } } },
    async (req) => {
      const { email } = parse(z.object({ email: emailSchema }), req.body);
      const [user] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
      if (user && SESSION_STATUSES.includes(user.status)) {
        // Limita a 3 pedidos por hora por conta.
        const [recent] = await db
          .select({ n: count() })
          .from(authTokens)
          .where(and(eq(authTokens.userId, user.id), eq(authTokens.type, "password_reset"), gt(authTokens.createdAt, new Date(Date.now() - 3_600_000))));
        const n = Number(recent?.n ?? 0);
        if (n < 3) {
          const security = await settings.get("security");
          const branding = await settings.get("branding");
          const token = await issueAuthToken(db, { userId: user.id, type: "password_reset", ttlMinutes: security.resetExpiryMinutes });
          const msg = resetEmail({
            name: user.name,
            link: `${config.appOrigin}/redefinir-senha/${token}`,
            platform: branding.platformName,
            expiresMinutes: security.resetExpiryMinutes,
          });
          await mailer.send({ to: user.email, ...msg });
        }
        await audit(req, "auth.password.reset_requested", { actorId: user.id, actorEmail: user.email, metadata: { throttled: n >= 3 } });
      } else {
        await audit(req, "auth.password.reset_requested", { outcome: "failure", actorEmail: email, metadata: { reason: "no_active_account" } });
      }
      return { ok: true, message: "Se o e-mail estiver cadastrado e ativo, você receberá as instruções em instantes." };
    },
  );

  app.get("/api/auth/password/reset/:token", { config: { public: true, allowPartial: true, rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req) => {
    const { token } = parse(z.object({ token: z.string().min(10).max(200) }), req.params);
    const row = await findValidToken(db, token, "password_reset");
    const security = await settings.get("security");
    return { valid: !!row, passwordMinLength: security.passwordMinLength };
  });

  async function assertNotReused(userId: string, password: string) {
    const history = await db.select().from(passwordHistory).where(eq(passwordHistory.userId, userId)).orderBy(desc(passwordHistory.createdAt)).limit(5);
    for (const h of history) {
      if (await verifyPassword(h.hash, password)) throw badRequest("Esta senha já foi utilizada. Escolha uma senha nova.");
    }
  }

  app.post(
    "/api/auth/password/reset",
    { config: { public: true, allowPartial: true, rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const body = parse(z.object({ token: z.string().min(10).max(200), password: z.string().min(1).max(200) }), req.body);
      const row = await findValidToken(db, body.token, "password_reset");
      if (!row) throw notFound("Link inválido ou expirado. Solicite uma nova redefinição.");
      const [user] = await db.select().from(users).where(eq(users.id, row.userId));
      if (!user || !SESSION_STATUSES.includes(user.status)) throw notFound("Link inválido ou expirado.");
      const security = await settings.get("security");
      const problems = passwordProblems(body.password, { minLength: security.passwordMinLength, name: user.name, email: user.email });
      if (problems.length) throw badRequest(problems[0]!, problems.map((message) => ({ path: "password", message })));
      await assertNotReused(user.id, body.password);
      if (!(await consumeToken(db, row.id))) throw notFound("Link já utilizado.");
      const hash = await hashPassword(body.password);
      await db.update(users).set({ passwordHash: hash, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null }).where(eq(users.id, user.id));
      await db.insert(passwordHistory).values({ userId: user.id, hash });
      const revoked = await revokeUserSessions(db, user.id, "password_reset");
      reply.clearCookie(cookieName, { path: "/" });
      await audit(req, "auth.password.reset", { actorId: user.id, actorEmail: user.email, metadata: { sessionsRevoked: revoked } });
      return { ok: true };
    },
  );

  app.post("/api/auth/password/change", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
    const me = currentUser(req);
    const body = parse(z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(1).max(200) }), req.body);
    const user = await loadUser(me.id);
    if (!user.passwordHash && config.crmUrl) throw badRequest("Você entra com a senha do CRM. Para trocá-la, use o próprio CRM.");
    if (!user.passwordHash || !(await verifyPassword(user.passwordHash, body.currentPassword))) {
      await audit(req, "auth.password.change", { outcome: "failure" });
      throw badRequest("Senha atual incorreta.");
    }
    const security = await settings.get("security");
    const problems = passwordProblems(body.newPassword, { minLength: security.passwordMinLength, name: user.name, email: user.email });
    if (problems.length) throw badRequest(problems[0]!, problems.map((message) => ({ path: "newPassword", message })));
    await assertNotReused(user.id, body.newPassword);
    const hash = await hashPassword(body.newPassword);
    await db.update(users).set({ passwordHash: hash, passwordChangedAt: new Date() }).where(eq(users.id, user.id));
    await db.insert(passwordHistory).values({ userId: user.id, hash });
    const revoked = await revokeUserSessions(db, user.id, "password_changed", req.auth!.session.id);
    await audit(req, "auth.password.change", { metadata: { otherSessionsRevoked: revoked } });
    return { ok: true };
  });

  // -------------------------------------------------------------------------
  // Sessões do próprio usuário
  // -------------------------------------------------------------------------
  app.get("/api/auth/sessions", async (req) => {
    const me = currentUser(req);
    const rows = await db
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, me.id), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date()), gt(sessions.idleExpiresAt, new Date())))
      .orderBy(desc(sessions.lastSeenAt));
    return rows.map((s) => ({
      id: s.id,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
      ip: s.ip,
      userAgent: s.userAgent,
      current: s.id === req.auth!.session.id,
    }));
  });

  app.delete("/api/auth/sessions/:id", async (req) => {
    const me = currentUser(req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const [s] = await db.select().from(sessions).where(and(eq(sessions.id, id), eq(sessions.userId, me.id)));
    if (!s) throw notFound();
    await revokeSession(db, id, "user_revoked");
    await audit(req, "auth.session.revoked", { targetType: "session", targetId: id });
    return { ok: true };
  });
}
