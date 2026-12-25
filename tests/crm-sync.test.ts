import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { jobTitles, sessions, teamLeaders, teams, users } from "../server/db/schema.js";
import { crmKey, signCrmSsoToken, type CrmSsoClaims } from "../server/services/crm-sso.js";
import type { CrmPerson } from "../server/services/crm-sync.js";
import { Client, createTestApp, createUser, ensureTerms } from "./helpers.js";

/** Cadastro espelhado do CRM: perfil, equipe, liderança, cargo e desligamento seguem o CRM. */
const SECRET = "segredo-compartilhado-crm-academy-sync-com-mais-de-32";
let crm: Server;
let app: FastifyInstance;
/** O que o CRM falso devolve em GET /api/integracoes/academy/usuarios. */
let crmPeople: CrmPerson[] = [];
let crmAuth: string | undefined;

function startFakeCrm(): Promise<string> {
  crm = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/api/integracoes/academy/usuarios") {
      crmAuth = req.headers.authorization;
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ users: crmPeople }));
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{}");
  });
  return new Promise((resolve) => crm.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(crm.address() as AddressInfo).port}`)));
}

function token(over: Partial<CrmSsoClaims>) {
  const now = Math.floor(Date.now() / 1000);
  return signCrmSsoToken(
    { iss: "vero-crm", aud: "vero-academy", sub: "1", email: "x@vero.com.br", name: "X", role: "consultor", job_title: null, iat: now, exp: now + 60, jti: randomBytes(16).toString("base64url"), ...over },
    SECRET,
  );
}

const sso = (c: Client, t: string) => c.get(`/api/auth/crm-sso?token=${encodeURIComponent(t)}&next=/`);
const syncAuth = `Bearer ${crmKey(SECRET, "sync").toString("base64url")}`;
const push = (people: unknown[], auth = syncAuth) =>
  app.inject({ method: "POST", url: "/api/integracoes/crm/usuarios", headers: { authorization: auth, "content-type": "application/json" }, payload: { users: people } });
const byEmail = async (email: string) => (await app.ctx.db.select().from(users).where(eq(users.email, email)))[0]!;
const teamName = async (id: string | null) => (id ? (await app.ctx.db.select().from(teams).where(eq(teams.id, id)))[0]?.name : null);
const ledTeams = async (userId: string) =>
  (await app.ctx.db.select({ name: teams.name }).from(teamLeaders).innerJoin(teams, eq(teams.id, teamLeaders.teamId)).where(eq(teamLeaders.userId, userId))).map((r) => r.name).sort();

beforeAll(async () => {
  const url = await startFakeCrm();
  app = await createTestApp({ env: { CRM_URL: url, CRM_ACADEMY_SECRET: SECRET } });
  await ensureTerms(app);
});

afterAll(async () => {
  await app.close();
  crm.close();
});

describe("a cada entrada pelo CRM", () => {
  it("equipe, liderança, cargo e perfil vêm do CRM", async () => {
    const res = await sso(
      new Client(app),
      token({ sub: "50", email: "lia.gestora@vero.com.br", name: "Lia Gestora", role: "gestor", job_title: "Gerente comercial", team: { id: "3", name: "Equipe Sul" }, leads: [{ id: "3", name: "Equipe Sul" }] }),
    );
    expect(res.statusCode).toBe(302);
    const lia = await byEmail("lia.gestora@vero.com.br");
    expect(lia).toMatchObject({ role: "leader", crmUserId: "50" });
    expect(await teamName(lia.teamId)).toBe("Equipe Sul");
    expect(await ledTeams(lia.id)).toEqual(["Equipe Sul"]);
    const [job] = await app.ctx.db.select().from(jobTitles).where(eq(jobTitles.id, lia.jobTitleId!));
    expect(job!.name).toBe("Gerente comercial");
    const [team] = await app.ctx.db.select().from(teams).where(eq(teams.id, lia.teamId!));
    expect(team!.crmId).toBe("3");
  });

  it("acompanha as mudanças feitas no CRM: equipe renomeada, novo perfil, nova liderança e novo e-mail", async () => {
    await sso(
      new Client(app),
      token({ sub: "50", email: "lia@vero.com.br", name: "Lia Souza", role: "consultor", job_title: "Especialista", team: { id: "3", name: "Equipe Sul e Oeste" }, leads: [{ id: "9", name: "Equipe Norte" }] }),
    );
    const [lia] = await app.ctx.db.select().from(users).where(eq(users.crmUserId, "50"));
    expect(lia).toMatchObject({ email: "lia@vero.com.br", name: "Lia Souza", role: "collaborator" });
    expect(await teamName(lia!.teamId)).toBe("Equipe Sul e Oeste");
    expect(await ledTeams(lia!.id)).toEqual(["Equipe Norte"]);
    // Uma só equipe para o id 3 do CRM (renomeada, não duplicada)
    expect((await app.ctx.db.select().from(teams).where(eq(teams.crmId, "3"))).length).toBe(1);
  });

  it("liga a equipe já criada na Academy com o mesmo nome e não mexe em liderança criada só na Academy", async () => {
    const [local] = await app.ctx.db.insert(teams).values({ name: "Pós-venda" }).returning();
    const [onlyHere] = await app.ctx.db.insert(teams).values({ name: "Comitê de qualidade" }).returning();
    const bruno = await createUser(app, { name: "Bruno" });
    await app.ctx.db.insert(teamLeaders).values({ teamId: onlyHere!.id, userId: bruno.id });
    await sso(new Client(app), token({ sub: "61", email: bruno.email, name: "Bruno", role: "gestor", team: { id: "12", name: "pós-venda" }, leads: [{ id: "12", name: "Pós-venda" }] }));
    const u = await byEmail(bruno.email);
    expect(u.teamId).toBe(local!.id);
    expect(await ledTeams(u.id)).toEqual(["Comitê de qualidade", "Pós-venda"]);
  });

  it("CRM antigo (sem equipe no token) mantém a equipe que já estava", async () => {
    const [t] = await app.ctx.db.insert(teams).values({ name: "Equipe manual" }).returning();
    const carla = await createUser(app, { name: "Carla", teamId: t!.id });
    await sso(new Client(app), token({ sub: "70", email: carla.email, name: "Carla" }));
    expect((await byEmail(carla.email)).teamId).toBe(t!.id);
  });
});

describe("avisos do CRM (servidor a servidor)", () => {
  it("recusa sem a chave do CRM", async () => {
    expect((await push([], "Bearer errado")).statusCode).toBe(401);
    expect((await push([], `Bearer ${crmKey(SECRET, "notify").toString("base64url")}`)).statusCode).toBe(401);
  });

  it("pessoa nova no CRM já aparece na Academy, ligada, e entra pelo menu Treinamentos", async () => {
    const res = await push([{ crm_user_id: "80", email: "novo.crm@vero.com.br", name: "Novo do CRM", role: "consultor", job_title: "Especialista", team: { id: "3", name: "Equipe Sul e Oeste" }, leads: [], active: true }]);
    expect(res.statusCode).toBe(200);
    expect(res.json().results).toEqual([{ crm_user_id: "80", outcome: "created" }]);
    const u = await byEmail("novo.crm@vero.com.br");
    expect(u).toMatchObject({ status: "invited", crmUserId: "80", role: "collaborator" });
    expect(await teamName(u.teamId)).toBe("Equipe Sul e Oeste");
    const entry = await sso(new Client(app), token({ sub: "80", email: "novo.crm@vero.com.br", name: "Novo do CRM", team: { id: "3", name: "Equipe Sul e Oeste" }, leads: [] }));
    expect(entry.headers.location).toBe("/");
    expect((await byEmail("novo.crm@vero.com.br")).status).toBe("active");
  });

  it("desativado no CRM: acesso trancado na hora (sessões encerradas); reativado no CRM: volta a entrar", async () => {
    const c = new Client(app);
    await sso(c, token({ sub: "90", email: "saiu@vero.com.br", name: "Vai Sair", role: "gestor", team: { id: "9", name: "Equipe Norte" }, leads: [{ id: "9", name: "Equipe Norte" }] }));
    const before = await byEmail("saiu@vero.com.br");
    expect(await ledTeams(before.id)).toEqual(["Equipe Norte"]);

    const off = await push([{ crm_user_id: "90", email: "saiu@vero.com.br", name: "Vai Sair", role: "gestor", active: false }]);
    expect(off.json().results[0].outcome).toBe("deactivated");
    const after = await byEmail("saiu@vero.com.br");
    expect(after.status).toBe("inactive");
    expect(await ledTeams(after.id)).toEqual([]);
    const open = await app.ctx.db.select().from(sessions).where(and(eq(sessions.userId, after.id), isNull(sessions.revokedAt)));
    expect(open).toEqual([]);
    expect((await c.get("/api/auth/me")).json().authenticated).toBe(false);

    const on = await push([{ crm_user_id: "90", email: "saiu@vero.com.br", name: "Vai Sair", role: "gestor", team: { id: "9", name: "Equipe Norte" }, leads: [{ id: "9", name: "Equipe Norte" }], active: true }]);
    expect(on.json().results[0].outcome).toBe("reactivated");
    const back = await byEmail("saiu@vero.com.br");
    expect(back.status).toBe("active");
    expect(await ledTeams(back.id)).toEqual(["Equipe Norte"]);
  });

  it("bloqueio feito na Academy continua valendo, mesmo ativo no CRM", async () => {
    const off = await createUser(app, { name: "Bloqueada aqui", status: "inactive" });
    const r = await push([{ crm_user_id: "95", email: off.email, name: "Bloqueada aqui", role: "consultor", active: true }]);
    expect(r.json().results[0].outcome).toBe("unchanged");
    expect((await byEmail(off.email)).status).toBe("inactive");
    expect((await sso(new Client(app), token({ sub: "95", email: off.email, name: "Bloqueada aqui" }))).headers.location).toBe("/entrar?sso=sem_acesso");
  });
});

describe("conferência completa com o CRM", () => {
  it("o administrador atualiza todo mundo pelo botão em Usuários", async () => {
    const admin = await createUser(app, { role: "admin" });
    const c = new Client(app);
    await c.login(admin);
    crmPeople = [
      { crm_user_id: "200", email: "lote1@vero.com.br", name: "Lote Um", role: "consultor", job_title: null, team: { id: "3", name: "Equipe Sul e Oeste" }, leads: [], active: true },
      { crm_user_id: "201", email: "lote2@vero.com.br", name: "Lote Dois", role: "gestor", job_title: "Gestor", team: null, leads: [{ id: "3", name: "Equipe Sul e Oeste" }], active: true },
      { crm_user_id: "90", email: "saiu@vero.com.br", name: "Vai Sair", role: "gestor", job_title: null, team: { id: "9", name: "Equipe Norte" }, leads: [], active: false },
      { crm_user_id: "202", email: "inativo.nunca.entrou@vero.com.br", name: "Nunca entrou", role: "consultor", job_title: null, team: null, leads: [], active: false },
    ];
    const res = await c.post("/api/admin/crm/sincronizar");
    expect(res.statusCode).toBe(200);
    expect(res.json().summary).toMatchObject({ total: 4, created: 2, deactivated: 1, skipped: 1 });
    expect(crmAuth).toBe(syncAuth);
    expect(await ledTeams((await byEmail("lote2@vero.com.br")).id)).toEqual(["Equipe Sul e Oeste"]);
    expect((await app.ctx.db.select().from(users).where(eq(users.email, "inativo.nunca.entrou@vero.com.br"))).length).toBe(0);
    const list = await c.get("/api/admin/users?q=lote");
    expect(list.json().every((u: { crmLinked: boolean }) => u.crmLinked)).toBe(true);
  });

  it("só o administrador usa a conferência", async () => {
    const c = new Client(app);
    await sso(c, token({ sub: "300", email: "colab.sync@vero.com.br", name: "Colaboradora" }));
    await c.refreshCsrf();
    expect((await c.post("/api/admin/crm/sincronizar")).statusCode).toBe(403);
  });
});
