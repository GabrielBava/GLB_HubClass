import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { auditLogs, users } from "../server/db/schema.js";
import { Client, createTestApp, createUser } from "./helpers.js";

/**
 * CRM simulado com o mesmo contrato do CRM da Vero: POST /api/login (exige o cabeçalho x-requested-with: crm,
 * devolve o cookie crm_sid), GET /api/me com o cookie e POST /api/logout.
 */
interface CrmAccount {
  password: string;
  name: string;
  role: string;
  active?: number;
  must_change_password?: number;
}
const crmAccounts = new Map<string, CrmAccount>();
const crmSessions = new Map<string, string>();
const crmCalls: string[] = [];
let crmDown = false;
let crm: Server;
let app: FastifyInstance;

function startFakeCrm(): Promise<string> {
  crm = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      crmCalls.push(`${req.method} ${req.url}`);
      const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "content-type": "application/json", ...headers });
        res.end(JSON.stringify(body));
      };
      if (crmDown) return send(502, { error: "Bad gateway" });
      if (req.method !== "GET" && req.headers["x-requested-with"] !== "crm") return send(403, { error: "Requisição sem o cabeçalho do CRM." });
      const sid = /crm_sid=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
      if (req.method === "POST" && req.url === "/api/login") {
        const body = JSON.parse(raw || "{}") as { email?: string; password?: string };
        const acc = crmAccounts.get(String(body.email).toLowerCase());
        if (!acc || acc.active === 0 || acc.password !== body.password) return send(401, { error: "E-mail ou senha inválidos." });
        const token = `t${crmSessions.size + 1}x${Math.random().toString(36).slice(2)}`;
        crmSessions.set(token, String(body.email).toLowerCase());
        return send(200, { ok: true }, { "set-cookie": `crm_sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200` });
      }
      if (req.method === "GET" && req.url === "/api/me") {
        const email = sid ? crmSessions.get(sid) : undefined;
        if (!email) return send(401, { error: "Sessão expirada." });
        const acc = crmAccounts.get(email)!;
        return send(200, { id: 7, name: acc.name, email, role: acc.role, team_id: null, active: acc.active ?? 1, modules: "[]", photo: null, job_title: "Especialista", must_change_password: acc.must_change_password ?? 0 });
      }
      if (req.method === "POST" && req.url === "/api/logout") {
        if (sid) crmSessions.delete(sid);
        return send(200, { ok: true });
      }
      if (req.method === "GET" && req.url === "/api/setup") return send(200, { needs_setup: false });
      send(404, { error: "Não encontrado." });
    });
  });
  return new Promise((resolve) => crm.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(crm.address() as AddressInfo).port}`)));
}

beforeAll(async () => {
  const url = await startFakeCrm();
  app = await createTestApp({ env: { CRM_URL: `${url}/` } });
});

afterAll(async () => {
  await app.close();
  crm.close();
});

const login = (email: string, password: string) => new Client(app).post("/api/auth/login", { email, password });

describe("login com o mesmo e-mail e senha do CRM", () => {
  it("cria a conta no primeiro login, com o perfil equivalente, e encerra a sessão aberta no CRM", async () => {
    crmAccounts.set("joana.especialista@vero.com.br", { password: "Crm-senha-123", name: "Joana Especialista", role: "consultor" });
    const res = await login("Joana.Especialista@vero.com.br", "Crm-senha-123");
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("ok");
    const [u] = await app.ctx.db.select().from(users).where(sql`lower(${users.email}) = 'joana.especialista@vero.com.br'`);
    expect(u).toMatchObject({ name: "Joana Especialista", role: "collaborator", status: "active", passwordHash: null });
    expect(crmSessions.size).toBe(0);
    // Segundo login: usa a conta já criada.
    expect((await login("joana.especialista@vero.com.br", "Crm-senha-123")).statusCode).toBe(200);
    expect((await app.ctx.db.select().from(users).where(sql`lower(${users.email}) = 'joana.especialista@vero.com.br'`)).length).toBe(1);
  });

  it("administrador e gestor do CRM entram como administrador e líder, com a verificação em duas etapas", async () => {
    crmAccounts.set("diretoria@vero.com.br", { password: "Crm-admin-456", name: "Diretoria Vero", role: "admin" });
    crmAccounts.set("gestora@vero.com.br", { password: "Crm-gestora-789", name: "Gestora Vero", role: "gestor" });
    const a = await login("diretoria@vero.com.br", "Crm-admin-456");
    expect(a.json().status).toBe("mfa_setup_required");
    const g = await login("gestora@vero.com.br", "Crm-gestora-789");
    expect(g.json().status).toBe("mfa_setup_required");
    const rows = await app.ctx.db.select({ email: users.email, role: users.role }).from(users).where(sql`${users.email} in ('diretoria@vero.com.br', 'gestora@vero.com.br')`);
    expect(Object.fromEntries(rows.map((r) => [r.email, r.role]))).toEqual({ "diretoria@vero.com.br": "admin", "gestora@vero.com.br": "leader" });
  });

  it("aceita a senha do CRM para quem já tinha conta na plataforma, sem mudar o perfil nem a senha local", async () => {
    const local = await createUser(app, { role: "collaborator" });
    crmAccounts.set(local.email, { password: "Senha-do-crm-2026", name: "Outro nome no CRM", role: "admin" });
    expect((await login(local.email, "Senha-do-crm-2026")).statusCode).toBe(200);
    expect((await login(local.email, local.password)).statusCode).toBe(200);
    const [u] = await app.ctx.db.select().from(users).where(eq(users.id, local.id));
    expect(u!.role).toBe("collaborator");
    expect(u!.passwordHash).not.toBeNull();
  });

  it("ativa um convite pendente quando a pessoa entra com a senha do CRM", async () => {
    const invited = await createUser(app, { status: "invited" });
    await app.ctx.db.update(users).set({ passwordHash: null }).where(eq(users.id, invited.id));
    crmAccounts.set(invited.email, { password: "Convite-via-crm-1", name: "Convidada", role: "consultor" });
    expect((await login(invited.email, "Convite-via-crm-1")).statusCode).toBe(200);
    const [u] = await app.ctx.db.select().from(users).where(eq(users.id, invited.id));
    expect(u!.status).toBe("active");
  });

  it("recusa senha errada, conta desligada e senha provisória do CRM", async () => {
    crmAccounts.set("errada@vero.com.br", { password: "Certa-123456", name: "Pessoa", role: "consultor" });
    const wrong = await login("errada@vero.com.br", "Errada-123456");
    expect(wrong.statusCode).toBe(401);
    expect((await app.ctx.db.select().from(users).where(eq(users.email, "errada@vero.com.br"))).length).toBe(0);

    const off = await createUser(app, { status: "inactive" });
    crmAccounts.set(off.email, { password: "Ainda-no-crm-1", name: "Desligada", role: "consultor" });
    expect((await login(off.email, "Ainda-no-crm-1")).statusCode).toBe(401);

    crmAccounts.set("novato@vero.com.br", { password: "Provisoria-123", name: "Novato", role: "consultor", must_change_password: 1 });
    const prov = await login("novato@vero.com.br", "Provisoria-123");
    expect(prov.statusCode).toBe(403);
    expect(prov.json().error.message).toContain("provisória");
    expect(crmSessions.size).toBe(0);
  });

  it("com o CRM fora do ar, avisa sem revelar nada e continua contando as tentativas", async () => {
    const local = await createUser(app);
    crmDown = true;
    try {
      const res = await login(local.email, "senha-errada-qualquer-1");
      expect(res.statusCode).toBe(503);
      expect(res.json().error.code).toBe("crm_unavailable");
      const [u] = await app.ctx.db.select().from(users).where(eq(users.id, local.id));
      expect(u!.failedLoginCount).toBe(1);
      // A senha da própria plataforma continua funcionando sem o CRM.
      expect((await login(local.email, local.password)).statusCode).toBe(200);
    } finally {
      crmDown = false;
    }
  });

  it("registra na auditoria o login pelo CRM e a criação da conta", async () => {
    const rows = await app.ctx.db.select({ action: auditLogs.action, metadata: auditLogs.metadata }).from(auditLogs).where(sql`${auditLogs.action} in ('user.created_from_crm', 'auth.login')`);
    expect(rows.some((r) => r.action === "user.created_from_crm")).toBe(true);
    expect(rows.some((r) => r.action === "auth.login" && (r.metadata as { via?: string } | null)?.via === "crm")).toBe(true);
  });

  it("mostra na tela de login e no diagnóstico que o login pelo CRM está ligado", async () => {
    const branding = await new Client(app).get("/api/public/branding");
    expect(branding.json().loginWithCrm).toBe(true);
    const health = await new Client(app).get("/api/health");
    expect(health.json().checks.crm).toBe("ok");
    // Nenhuma chamada ao CRM saiu sem o cabeçalho exigido.
    expect(crmCalls.filter((c) => c.startsWith("POST")).length).toBeGreaterThan(0);
  });
});
