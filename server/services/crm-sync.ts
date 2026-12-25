import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "../db/client.js";
import { jobTitles, teamLeaders, teams, users } from "../db/schema.js";
import { roleFromCrm } from "./crm.js";
import { CrmTeamSchema, crmKey } from "./crm-sso.js";
import { executeOffboarding } from "./offboarding.js";

/**
 * Cadastro espelhado do CRM. Para quem entra pelo CRM, o CRM é a fonte da verdade:
 * - perfil: administrador → administrador; gestor → líder; demais → colaborador;
 * - equipe do CRM → equipe da Academy (criada ou renomeada aqui, ligada pelo id do CRM);
 * - líder de equipe no CRM → líder da mesma equipe aqui (vê o progresso e as dúvidas do time);
 * - cargo do CRM → cargo da Academy (filtra as trilhas recomendadas);
 * - desativado no CRM (ou sem o módulo Treinamentos) → acesso trancado aqui na hora, com o histórico preservado.
 *
 * Equipes e lideranças criadas só na Academy (sem vínculo com o CRM) não são mexidas.
 */
export const CRM_OFFBOARD_REASON = "Desativado no CRM";

export const CrmPersonSchema = z.object({
  crm_user_id: z.coerce.string().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  name: z.string().trim().min(1).max(200),
  role: z.string().trim().max(40),
  job_title: z.string().trim().max(300).nullish(),
  team: CrmTeamSchema.nullish(),
  leads: z.array(CrmTeamSchema).max(50).optional(),
  /** Ativo no CRM e com acesso ao módulo Treinamentos. */
  active: z.boolean(),
});
export type CrmPerson = z.infer<typeof CrmPersonSchema>;

type User = typeof users.$inferSelect;

/** Equipe da Academy ligada à equipe do CRM: procura pelo id do CRM, depois por uma equipe de mesmo nome ainda sem vínculo. */
async function ensureTeam(db: DB, crm: { id: string; name: string }): Promise<string> {
  const [linked] = await db.select().from(teams).where(eq(teams.crmId, crm.id)).limit(1);
  if (linked) {
    if (linked.name !== crm.name) {
      const [taken] = await db.select({ id: teams.id }).from(teams).where(sql`lower(${teams.name}) = lower(${crm.name}) and ${teams.id} <> ${linked.id}`).limit(1);
      if (!taken) await db.update(teams).set({ name: crm.name }).where(eq(teams.id, linked.id));
    }
    return linked.id;
  }
  const [sameName] = await db.select().from(teams).where(sql`lower(${teams.name}) = lower(${crm.name}) and ${teams.crmId} is null`).limit(1);
  if (sameName) {
    await db.update(teams).set({ crmId: crm.id }).where(eq(teams.id, sameName.id));
    return sameName.id;
  }
  for (const name of [crm.name, `${crm.name} (CRM ${crm.id})`]) {
    const [created] = await db.insert(teams).values({ name, crmId: crm.id }).onConflictDoNothing().returning({ id: teams.id });
    if (created) return created.id;
    // Criada ao mesmo tempo por outra requisição
    const [again] = await db.select({ id: teams.id }).from(teams).where(eq(teams.crmId, crm.id)).limit(1);
    if (again) return again.id;
  }
  throw new Error(`não foi possível criar a equipe do CRM ${crm.id}`);
}

async function ensureJobTitle(db: DB, name: string): Promise<string> {
  const find = () => db.select({ id: jobTitles.id }).from(jobTitles).where(sql`lower(${jobTitles.name}) = lower(${name})`).limit(1);
  const [found] = await find();
  if (found) return found.id;
  const [created] = await db.insert(jobTitles).values({ name }).onConflictDoNothing().returning({ id: jobTitles.id });
  if (created) return created.id;
  const [again] = await find();
  return again!.id;
}

/** Conta da Academy de uma pessoa do CRM: pelo vínculo (id do CRM) ou, na primeira vez, pelo e-mail. */
export async function findCrmUser(db: DB, crmUserId: string, email: string): Promise<User | undefined> {
  const [byLink] = await db.select().from(users).where(eq(users.crmUserId, crmUserId)).limit(1);
  if (byLink) return byLink;
  const [byEmail] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
  return byEmail;
}

/** Desativada pelo CRM (e não anonimizada): volta a entrar quando o CRM reativa a pessoa. */
export function lockedByCrm(user: User): boolean {
  return user.status === "inactive" && user.offboardReason === CRM_OFFBOARD_REASON && !user.anonymizedAt;
}

export async function reactivateFromCrm(db: DB, user: User, status: "active" | "pending_approval" = "active"): Promise<User> {
  const [updated] = await db
    .update(users)
    .set({ status, deactivatedAt: null, offboardAt: null, offboardReason: null, offboardedBy: null, failedLoginCount: 0, lockedUntil: null, updatedAt: new Date() })
    .where(eq(users.id, user.id))
    .returning();
  return updated!;
}

/**
 * Aplica o cadastro do CRM a uma conta da Academy. Devolve a conta atualizada e o que mudou (para a auditoria).
 * Equipe e lideranças só mudam quando o CRM as informa (CRMs antigos não enviam).
 */
export async function applyCrmProfile(
  db: DB,
  user: User,
  p: { crmUserId: string; email: string; name: string; role: string; jobTitle?: string | null; team?: { id: string; name: string } | null; leads?: { id: string; name: string }[] },
): Promise<{ user: User; changed: string[] }> {
  const changed: string[] = [];
  const set: Partial<typeof users.$inferInsert> = { crmUserId: p.crmUserId, crmSyncedAt: new Date() };
  if (user.crmUserId !== p.crmUserId) changed.push("vínculo");
  if (user.name !== p.name) (set.name = p.name), changed.push("nome");
  if (user.email.toLowerCase() !== p.email) {
    const [taken] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${p.email} and ${users.id} <> ${user.id}`).limit(1);
    if (!taken) (set.email = p.email), changed.push("e-mail");
  }
  const role = roleFromCrm(p.role);
  if (user.role !== role) (set.role = role), changed.push("perfil");
  if (p.jobTitle) {
    const jobTitleId = await ensureJobTitle(db, p.jobTitle);
    if (user.jobTitleId !== jobTitleId) (set.jobTitleId = jobTitleId), changed.push("cargo");
  }
  if (p.team !== undefined) {
    if (p.team) {
      const teamId = await ensureTeam(db, p.team);
      if (user.teamId !== teamId) (set.teamId = teamId), changed.push("equipe");
    } else if (user.teamId) {
      // Sem equipe no CRM: sai só de equipe que veio do CRM (equipe criada na Academy fica)
      const [current] = await db.select({ crmId: teams.crmId }).from(teams).where(eq(teams.id, user.teamId)).limit(1);
      if (current?.crmId) (set.teamId = null), changed.push("equipe");
    }
  }
  if (p.leads !== undefined) {
    const wanted = new Set<string>();
    for (const t of p.leads) wanted.add(await ensureTeam(db, t));
    const current = await db
      .select({ teamId: teamLeaders.teamId })
      .from(teamLeaders)
      .innerJoin(teams, eq(teams.id, teamLeaders.teamId))
      .where(and(eq(teamLeaders.userId, user.id), isNotNull(teams.crmId)));
    const have = new Set(current.map((r) => r.teamId));
    const remove = [...have].filter((id) => !wanted.has(id));
    const add = [...wanted].filter((id) => !have.has(id));
    if (remove.length) await db.delete(teamLeaders).where(and(eq(teamLeaders.userId, user.id), inArray(teamLeaders.teamId, remove)));
    if (add.length) await db.insert(teamLeaders).values(add.map((teamId) => ({ teamId, userId: user.id }))).onConflictDoNothing();
    if (remove.length || add.length) changed.push("liderança");
  }
  set.updatedAt = changed.length ? new Date() : user.updatedAt;
  const [updated] = await db.update(users).set(set).where(eq(users.id, user.id)).returning();
  return { user: updated!, changed };
}

export type SyncOutcome = "created" | "updated" | "unchanged" | "deactivated" | "reactivated" | "skipped";

/**
 * Uma pessoa do CRM (aviso de alteração ou conferência periódica):
 * - nova e ativa: a conta é criada já ligada (aparece em Usuários e pode receber trilhas antes do primeiro acesso);
 * - desativada no CRM: acesso trancado aqui (sessões encerradas, liderança removida, histórico preservado);
 * - reativada no CRM: volta a entrar, se foi o CRM que a desativou (um bloqueio feito na Academy continua valendo).
 */
export async function syncCrmPerson(
  db: DB,
  p: CrmPerson,
  opts: { approvalRequired: boolean } = { approvalRequired: false },
): Promise<{ outcome: SyncOutcome; user?: User; changed: string[] }> {
  const profile = { crmUserId: p.crm_user_id, email: p.email, name: p.name, role: p.role, jobTitle: p.job_title ?? null, team: p.team, leads: p.leads };
  let user = await findCrmUser(db, p.crm_user_id, p.email);
  if (!user) {
    if (!p.active) return { outcome: "skipped", changed: [] };
    const [created] = await db
      .insert(users)
      .values({ name: p.name, email: p.email, role: roleFromCrm(p.role), status: "invited", approvalRequired: opts.approvalRequired, crmUserId: p.crm_user_id })
      .onConflictDoNothing()
      .returning();
    if (!created) return { outcome: "skipped", changed: [] };
    const { user: linked } = await applyCrmProfile(db, created, profile);
    return { outcome: "created", user: linked, changed: [] };
  }
  if (!p.active) {
    if (user.status === "inactive") return { outcome: "unchanged", user, changed: [] };
    await executeOffboarding(db, user.id, { by: null, reason: CRM_OFFBOARD_REASON });
    return { outcome: "deactivated", user: { ...user, status: "inactive" }, changed: ["status"] };
  }
  let outcome: SyncOutcome = "updated";
  if (user.status === "inactive") {
    if (!lockedByCrm(user)) return { outcome: "unchanged", user, changed: [] };
    user = await reactivateFromCrm(db, user);
    outcome = "reactivated";
  }
  const { user: updated, changed } = await applyCrmProfile(db, user, profile);
  if (outcome === "updated" && !changed.length) outcome = "unchanged";
  return { outcome, user: updated, changed };
}

/** Busca no CRM a lista de pessoas (conferência periódica e botão "Atualizar do CRM"). */
export async function fetchCrmPeople(crmUrl: string, secret: string, fetchImpl: typeof fetch = fetch): Promise<CrmPerson[]> {
  const res = await fetchImpl(`${crmUrl}/api/integracoes/academy/usuarios`, {
    headers: { accept: "application/json", authorization: `Bearer ${crmKey(secret, "sync").toString("base64url")}` },
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`o CRM respondeu ${res.status} à lista de usuários`);
  const body = z.object({ users: z.array(z.unknown()).max(5000) }).parse(await res.json());
  return body.users.flatMap((u) => {
    const r = CrmPersonSchema.safeParse(u);
    return r.success ? [r.data] : [];
  });
}

export interface SyncSummary {
  total: number;
  created: number;
  updated: number;
  deactivated: number;
  reactivated: number;
  unchanged: number;
  skipped: number;
}

export async function syncCrmPeople(db: DB, people: CrmPerson[], opts: { approvalRequired: boolean }): Promise<SyncSummary> {
  const summary: SyncSummary = { total: people.length, created: 0, updated: 0, deactivated: 0, reactivated: 0, unchanged: 0, skipped: 0 };
  for (const p of people) summary[(await syncCrmPerson(db, p, opts)).outcome]++;
  return summary;
}

/** Conferência completa com o CRM (rotina periódica e botão em Usuários). */
export async function pullFromCrm(db: DB, crmUrl: string, secret: string, opts: { approvalRequired: boolean }, fetchImpl: typeof fetch = fetch) {
  return syncCrmPeople(db, await fetchCrmPeople(crmUrl, secret, fetchImpl), opts);
}
