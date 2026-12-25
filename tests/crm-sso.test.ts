import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { leaderAreas, notifications, users } from "../server/db/schema.js";
import { crmKey, signCrmSsoToken, type CrmSsoClaims } from "../server/services/crm-sso.js";
import { buildPublishedTrack, Client, createTestApp, createUser, ensureTerms } from "./helpers.js";

/** Login único a partir do menu Treinamentos do CRM e avisos enviados ao sino do CRM. */
const SECRET = "segredo-compartilhado-crm-academy-com-mais-de-32";
const received: { auth: string | undefined; body: { source: string; items: { email: string; title: string; path: string | null; type: string }[] } }[] = [];
let crm: Server;
let app: FastifyInstance;

function startFakeCrm(): Promise<string> {
  crm = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (req.method === "POST" && req.url === "/api/integracoes/academy/notificacoes") {
        received.push({ auth: req.headers.authorization, body: JSON.parse(raw) });
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ delivered: 1 }));
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    });
  });
  return new Promise((resolve) => crm.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(crm.address() as AddressInfo).port}`)));
}

function token(over: Partial<CrmSsoClaims> = {}, secret = SECRET) {
  const now = Math.floor(Date.now() / 1000);
  const email = over.email ?? "ana.crm@vero.com.br";
  // Cada pessoa tem o seu id no CRM (aqui, derivado do e-mail)
  const sub = over.sub ?? `crm-${email}`;
  return signCrmSsoToken(
    { iss: "vero-crm", aud: "vero-academy", sub, email, name: "Ana do CRM", role: "consultor", job_title: null, iat: now, exp: now + 60, jti: randomBytes(16).toString("base64url"), ...over },
    secret,
  );
}

async function sso(client: Client, t: string, next = "/trilhas") {
  return client.get(`/api/auth/crm-sso?token=${encodeURIComponent(t)}&next=${encodeURIComponent(next)}`);
}

beforeAll(async () => {
  const url = await startFakeCrm();
  app = await createTestApp({ env: { CRM_URL: url, CRM_ACADEMY_SECRET: SECRET } });
  await ensureTerms(app);
});

afterAll(async () => {
  await app.close();
  crm.close();
});

describe("login único pelo menu Treinamentos do CRM", () => {
  it("abre a plataforma já logada, cria a conta no primeiro acesso e vai para a página pedida", async () => {
    const c = new Client(app);
    const res = await sso(c, token());
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("/trilhas");
    expect(c.cookie).toBeTruthy();
    const me = await c.get("/api/auth/me");
    expect(me.json().user).toMatchObject({ email: "ana.crm@vero.com.br", role: "collaborator" });
  });

  it("recusa token reaproveitado, vencido, com assinatura errada ou com outro segredo", async () => {
    const t = token({ email: "bia.crm@vero.com.br", name: "Bia" });
    expect((await sso(new Client(app), t)).headers.location).toBe("/trilhas");
    expect((await sso(new Client(app), t)).headers.location).toBe("/entrar?sso=reutilizado");
    const old = Math.floor(Date.now() / 1000) - 600;
    expect((await sso(new Client(app), token({ iat: old, exp: old + 60 }))).headers.location).toBe("/entrar?sso=expirado");
    expect((await sso(new Client(app), token({}, "outro-segredo-qualquer-com-mais-de-32-caracteres"))).headers.location).toBe("/entrar?sso=invalido");
    expect((await sso(new Client(app), `${t.split(".")[0]}.assinatura`)).headers.location).toBe("/entrar?sso=invalido");
    expect((await sso(new Client(app), "lixo")).headers.location).toBe("/entrar?sso=invalido");
  });

  it("não redireciona para fora da plataforma", async () => {
    const res = await sso(new Client(app), token({ email: "caio.crm@vero.com.br", name: "Caio" }), "//site-malicioso.com/x");
    expect(res.headers.location).toBe("/");
  });

  it("administrador e gestor do CRM passam pela verificação em duas etapas", async () => {
    const a = await sso(new Client(app), token({ email: "diretoria.sso@vero.com.br", name: "Diretoria", role: "admin" }), "/admin");
    expect(a.headers.location).toBe(`/entrar/configurar-mfa?next=${encodeURIComponent("/admin")}`);
    const g = await sso(new Client(app), token({ email: "gestora.sso@vero.com.br", name: "Gestora", role: "gestor" }));
    expect(g.headers.location).toContain("/entrar/configurar-mfa");
    const rows = await app.ctx.db.select({ email: users.email, role: users.role }).from(users).where(sql`${users.email} in ('diretoria.sso@vero.com.br', 'gestora.sso@vero.com.br')`);
    expect(Object.fromEntries(rows.map((r) => [r.email, r.role]))).toEqual({ "diretoria.sso@vero.com.br": "admin", "gestora.sso@vero.com.br": "leader" });
  });

  it("conta desligada na plataforma não entra, mesmo logada no CRM", async () => {
    const off = await createUser(app, { status: "inactive" });
    const res = await sso(new Client(app), token({ email: off.email, name: "Desligada" }));
    expect(res.headers.location).toBe("/entrar?sso=sem_acesso");
  });
});

describe("acesso só pelo CRM", () => {
  it("a tela de entrada aponta para o CRM", async () => {
    const b = (await new Client(app).get("/api/public/branding")).json();
    expect(b.accessViaCrmOnly).toBe(true);
    expect(b.crmEntryUrl).toMatch(/\/api\/academy\/abrir$/);
    expect(b.loginWithCrm).toBe(false);
  });

  it("e-mail e senha só valem para administradores (entrada de emergência)", async () => {
    const collab = await createUser(app);
    const r = await new Client(app).post("/api/auth/login", { email: collab.email, password: collab.password });
    expect(r.statusCode).toBe(401);
    expect(r.json().error.message).toContain("menu Treinamentos do CRM");
    // A recusa é igual para senha certa ou errada (não revela quem é administrador).
    const wrong = await new Client(app).post("/api/auth/login", { email: collab.email, password: "outra-senha-qualquer-1" });
    expect(wrong.json().error.message).toBe(r.json().error.message);
    const admin = await createUser(app, { role: "admin" });
    const a = await new Client(app).post("/api/auth/login", { email: admin.email, password: admin.password });
    expect(a.statusCode).toBe(200);
    expect(a.json().status).toBe("mfa_required");
  });
});

describe("avisos no sino do CRM", () => {
  it("nova dúvida de colaborador avisa líder da área e administradores, também no CRM", async () => {
    const adminUser = await createUser(app, { role: "admin" });
    const admin = new Client(app);
    await admin.login(adminUser);
    const { area, content } = await buildPublishedTrack(admin, { mode: "livre", title: "Trilha com dúvidas" });
    const leader = await createUser(app, { role: "leader" });
    await app.ctx.db.insert(leaderAreas).values({ userId: leader.id, areaId: area.id });
    const collab = await createUser(app, { name: "Colaboradora Curiosa" });

    const c = new Client(app);
    await sso(c, token({ email: collab.email, name: "Colaboradora Curiosa" }), "/");
    await c.refreshCsrf();
    await c.acceptTerms();
    received.length = 0;
    const q = await c.post(`/api/contents/${content.id}/comments`, { body: "Como funciona o lance embutido?" });
    expect(q.statusCode).toBe(200);

    const notified = await app.ctx.db
      .select({ email: users.email })
      .from(notifications)
      .innerJoin(users, eq(users.id, notifications.userId))
      .where(eq(notifications.type, "question_posted"));
    const emails = notified.map((r) => r.email);
    expect(emails).toContain(leader.email);
    expect(emails).toContain(adminUser.email);
    expect(emails).not.toContain(collab.email);

    const push = received.find((r) => r.body.items.some((i) => i.type === "question_posted"));
    expect(push?.auth).toBe(`Bearer ${crmKey(SECRET, "notify").toString("base64url")}`);
    expect(push?.body.source).toBe("Vero Academy");
    const item = push!.body.items.find((i) => i.email === leader.email)!;
    expect(item).toMatchObject({ title: "Nova dúvida de colaborador", path: `/conteudos/${content.id}?painel=comentarios` });
  });

  it("o diagnóstico mostra o login único ligado", async () => {
    const h = (await new Client(app).get("/api/health")).json();
    expect(h.checks).toMatchObject({ crmSso: true, crmOnlyAccess: true });
  });

  it("um token vencido também não abre a sessão de quem já tinha conta", async () => {
    const u = await createUser(app);
    const old = Math.floor(Date.now() / 1000) - 3600;
    const c = new Client(app);
    await sso(c, token({ email: u.email, iat: old, exp: old + 60 }));
    expect(c.cookie).toBeNull();
    const [row] = await app.ctx.db.select().from(users).where(eq(users.id, u.id));
    expect(row!.lastLoginAt).toBeNull();
  });
});
