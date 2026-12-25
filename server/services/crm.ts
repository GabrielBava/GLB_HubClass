import { z } from "zod";
import type { Role } from "../../shared/domain.js";

/**
 * Login com o mesmo e-mail e senha do CRM da Vero. A senha é conferida pelo próprio CRM (POST /api/login),
 * pela internet e só por HTTPS: nada é copiado e a plataforma não acessa o banco do CRM. Com o login aceito,
 * lê o cadastro da pessoa (GET /api/me) e encerra na hora a sessão aberta no CRM (POST /api/logout).
 */
export type CrmCheck =
  | { ok: true; user: CrmUser }
  | { ok: false; reason: "invalid" | "locked" | "must_change_password" | "unavailable"; detail?: string };

export interface CrmUser {
  name: string;
  email: string;
  /** Perfil no CRM: admin, gestor, consultor ou leitura. */
  crmRole: string;
  jobTitle: string | null;
}

const MeSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().toLowerCase().email(),
  role: z.string().trim().max(40),
  active: z.union([z.boolean(), z.number()]).optional(),
  job_title: z.string().nullish(),
  must_change_password: z.union([z.boolean(), z.number()]).nullish(),
});

const TIMEOUT_MS = 8000;
const COOKIE = "crm_sid";

/** Perfil do CRM → perfil da plataforma (aplicado a cada entrada pelo CRM e quando o CRM avisa uma alteração). */
export function roleFromCrm(crmRole: string): Role {
  if (crmRole === "admin") return "admin";
  if (crmRole === "gestor") return "leader";
  return "collaborator";
}

export async function checkCrmLogin(baseUrl: string, email: string, password: string, fetchImpl: typeof fetch = fetch): Promise<CrmCheck> {
  // O CRM só aceita requisições que alteram dados com este cabeçalho (proteção contra CSRF).
  const headers = { "content-type": "application/json", accept: "application/json", "x-requested-with": "crm" };
  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl}/api/login`, {
      method: "POST",
      headers,
      body: JSON.stringify({ email, password }),
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    return { ok: false, reason: "unavailable", detail: (err as Error).message };
  }
  if (res.status === 400 || res.status === 401 || res.status === 403) return { ok: false, reason: "invalid" };
  if (res.status === 429) return { ok: false, reason: "locked" };
  if (!res.ok) return { ok: false, reason: "unavailable", detail: `login HTTP ${res.status}` };

  const token = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0]!.trim())
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  if (!token) return { ok: false, reason: "unavailable", detail: "o CRM não devolveu a sessão" };
  const cookie = `${COOKIE}=${token}`;

  try {
    const me = await fetchImpl(`${baseUrl}/api/me`, { headers: { accept: "application/json", cookie }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!me.ok) return { ok: false, reason: "unavailable", detail: `me HTTP ${me.status}` };
    const parsed = MeSchema.safeParse(await me.json());
    if (!parsed.success) return { ok: false, reason: "unavailable", detail: "cadastro do CRM em formato inesperado" };
    const u = parsed.data;
    // Defesa extra: a sessão aberta tem de ser da mesma pessoa que digitou o e-mail.
    if (u.email !== email.toLowerCase() || u.active === false || u.active === 0) return { ok: false, reason: "invalid" };
    // Senha provisória do CRM: a pessoa precisa trocá-la lá antes de usá-la aqui.
    if (u.must_change_password) return { ok: false, reason: "must_change_password" };
    return { ok: true, user: { name: u.name, email: u.email, crmRole: u.role, jobTitle: u.job_title ?? null } };
  } catch (err) {
    return { ok: false, reason: "unavailable", detail: (err as Error).message };
  } finally {
    // Não deixa sessão aberta no CRM em nome da pessoa.
    await fetchImpl(`${baseUrl}/api/logout`, { method: "POST", headers: { ...headers, cookie }, body: "{}", redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => undefined);
  }
}
