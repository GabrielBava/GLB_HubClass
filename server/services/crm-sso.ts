import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/**
 * Integração com o CRM da Vero pelo segredo compartilhado CRM_ACADEMY_SECRET (o mesmo valor nos dois projetos).
 *
 * - Login único: o menu Treinamentos do CRM abre /api/auth/crm-sso?token=…, com um token assinado (HMAC-SHA256)
 *   que vale 60 segundos e uma única vez. O token traz quem está logado no CRM (e-mail, nome e perfil).
 * - Avisos: cada notificação criada aqui também é enviada ao sino do CRM, que abre o Academy já no lugar certo.
 *
 * - Cadastro: equipe, liderança, cargo, perfil e desligamento vêm do CRM (no login, quando o CRM muda alguém e numa
 *   conferência periódica). Ver services/crm-sync.ts.
 *
 * Do segredo saem chaves diferentes (uma por finalidade): a do login nunca trafega; a dos avisos e a do cadastro vão no
 * cabeçalho Authorization, só por HTTPS.
 */
export function crmKey(secret: string, purpose: "sso" | "notify" | "sync"): Buffer {
  return createHmac("sha256", secret).update(`vero-academy:${purpose}`).digest();
}

/** Equipe do CRM (id e nome lá). */
export const CrmTeamSchema = z.object({ id: z.coerce.string().min(1).max(40), name: z.string().trim().min(1).max(200) });

const ClaimsSchema = z.object({
  iss: z.literal("vero-crm"),
  aud: z.literal("vero-academy"),
  sub: z.string().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  name: z.string().trim().min(1).max(200),
  role: z.string().trim().max(40),
  job_title: z.string().nullish(),
  /** Equipe da pessoa no CRM e equipes que ela lidera (CRMs antigos não enviam: o cadastro fica como está). */
  team: CrmTeamSchema.nullish(),
  leads: z.array(CrmTeamSchema).max(50).optional(),
  iat: z.number().int(),
  exp: z.number().int(),
  jti: z.string().min(16).max(100),
});
export type CrmSsoClaims = z.infer<typeof ClaimsSchema>;

/** Validade máxima aceita para um token (o CRM emite com 60 s) e a tolerância de relógio entre os servidores. */
const MAX_LIFETIME_S = 120;
const CLOCK_SKEW_S = 30;

export type SsoCheck = { ok: true; claims: CrmSsoClaims } | { ok: false; reason: "malformed" | "signature" | "expired" };

export function verifyCrmSsoToken(token: string, secret: string, nowMs = Date.now()): SsoCheck {
  const [body, sig, extra] = String(token).split(".");
  if (!body || !sig || extra !== undefined || body.length > 4000) return { ok: false, reason: "malformed" };
  const expected = createHmac("sha256", crmKey(secret, "sso")).update(body).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return { ok: false, reason: "signature" };
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const parsed = ClaimsSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "malformed" };
  const c = parsed.data;
  const now = Math.floor(nowMs / 1000);
  if (c.exp < now - CLOCK_SKEW_S || c.iat > now + CLOCK_SKEW_S || c.exp - c.iat > MAX_LIFETIME_S) return { ok: false, reason: "expired" };
  return { ok: true, claims: c };
}

/** Assina um token no mesmo formato do CRM (usado nos testes e na verificação local de ponta a ponta). */
export function signCrmSsoToken(claims: CrmSsoClaims, secret: string): string {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${body}.${createHmac("sha256", crmKey(secret, "sso")).update(body).digest("base64url")}`;
}

/** Caminho interno para depois do login (impede redirecionar para outro site). */
export function safeNextPath(p: unknown): string {
  const s = typeof p === "string" ? p : "";
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\") && s.length <= 300 && !/[\r\n]/.test(s) ? s : "/";
}

export interface CrmNotice {
  email: string;
  title: string;
  body: string;
  /** Caminho dentro do Academy (ex.: /lider/duvidas); o CRM abre o Academy já nesse ponto. */
  path: string | null;
  type: string;
}

/** Envia avisos ao sino do CRM. Falhas não interrompem a operação: o aviso continua no sino do Academy. */
export async function pushNoticesToCrm(
  crmUrl: string,
  secret: string,
  source: string,
  items: CrmNotice[],
  log: { warn: (o: object, m: string) => void },
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (!items.length) return;
  try {
    const res = await fetchImpl(`${crmUrl}/api/integracoes/academy/notificacoes`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", authorization: `Bearer ${crmKey(secret, "notify").toString("base64url")}` },
      body: JSON.stringify({ source, items }),
      redirect: "manual",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) log.warn({ status: res.status }, "O CRM recusou os avisos do Academy");
  } catch (err) {
    log.warn({ err: (err as Error).message }, "Não foi possível enviar os avisos ao CRM");
  }
}
