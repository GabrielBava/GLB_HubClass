import { eq } from "drizzle-orm";
import type { AppContext } from "../app.js";
import { notifications, users } from "../db/schema.js";
import { notificationEmail } from "./emails.js";
import { pushNoticesToCrm, type CrmNotice } from "./crm-sso.js";
import type { NotificationType } from "../../shared/domain.js";

export interface NotifyInput {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string;
  link?: string | null;
  /** Evita notificações repetidas: a mesma chave para o mesmo usuário só é criada uma vez. */
  dedupeKey?: string | null;
}

/** Grava a notificação e envia o e-mail (se configurado). Devolve o aviso para o CRM quando ela é nova. */
async function store(ctx: AppContext, input: NotifyInput): Promise<CrmNotice | null> {
  const inserted = await ctx.db
    .insert(notifications)
    .values({
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body ?? "",
      link: input.link ?? null,
      dedupeKey: input.dedupeKey ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: notifications.id });
  if (!inserted.length) return null;

  const crm = !!ctx.config.crmSso && !!ctx.config.crmUrl;
  const prefs = await ctx.settings.get("notifications");
  const wantsEmail = prefs.emailEnabled && ctx.mailer.configured && prefs.emailTypes.includes(input.type);
  if (!crm && !wantsEmail) return null;
  const [user] = await ctx.db.select().from(users).where(eq(users.id, input.userId));
  if (!user || user.status !== "active") return null;

  if (wantsEmail && user.preferences.emailNotifications !== false) {
    const branding = await ctx.settings.get("branding");
    const msg = notificationEmail({
      name: user.name,
      title: input.title,
      body: input.body ?? "",
      link: input.link ? `${ctx.config.appOrigin}${input.link}` : null,
      platform: branding.platformName,
    });
    // O envio não bloqueia a operação principal.
    void ctx.mailer
      .send({ to: user.email, ...msg })
      .then(() => ctx.db.update(notifications).set({ emailedAt: new Date() }).where(eq(notifications.id, inserted[0]!.id)))
      .catch(() => undefined);
  }
  return crm ? { email: user.email, title: input.title, body: input.body ?? "", path: input.link ?? null, type: input.type } : null;
}

/** Avisos também no sino do CRM (login único configurado), num único envio por evento. */
async function pushToCrm(ctx: AppContext, items: (CrmNotice | null)[]) {
  const list = items.filter((i): i is CrmNotice => !!i);
  if (!list.length || !ctx.config.crmSso || !ctx.config.crmUrl) return;
  const branding = await ctx.settings.get("branding");
  await pushNoticesToCrm(ctx.config.crmUrl, ctx.config.crmSso.secret, branding.platformName, list, crmLog);
}

const crmLog = { warn: (o: object, m: string) => console.warn(`${m}:`, JSON.stringify(o)) };

export async function notify(ctx: AppContext, input: NotifyInput): Promise<void> {
  await pushToCrm(ctx, [await store(ctx, input)]);
}

export async function notifyMany(ctx: AppContext, userIds: string[], input: Omit<NotifyInput, "userId">) {
  const items: (CrmNotice | null)[] = [];
  for (const userId of userIds) items.push(await store(ctx, { ...input, userId }));
  await pushToCrm(ctx, items);
}
