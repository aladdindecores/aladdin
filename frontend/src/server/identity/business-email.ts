import "server-only";

import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import type { EmailTransport } from "@/server/email/transactional";
import { byteaHex, confirmationMessage, fromBase64Url, toBase64Url } from "./contact-email";

/**
 * Confirming the e-mail written on a business (20261228100000): a single-use link to that address, then an explicit press.
 *
 * It is separate from the person's contact email (contact-email.ts) on purpose: that one is the account's own address and asks
 * for the current password, which a Google account may not have. Here the database names the address (the one on the
 * organization), decides who may ask, and holds the limits; this module mints the token, gives the database only its SHA-256,
 * and sends the message.
 */
export type SendLinkResult = { status: "sent"; email: string } | { status: "confirmed" | "limited" | "forbidden" | "unavailable" };
export type LinkState = { state: "valid" | "expired" | "invalid"; email: string | null };
export type ConfirmLinkResult = "confirmed" | "expired" | "invalid" | "unavailable";

export type BusinessEmailDeps = {
  /** Service-role client: the organization_email_link_* functions are service_role only. */
  service: Pick<SupabaseClient<Database>, "rpc">;
  send: EmailTransport;
  /** 32 random bytes. */
  randomBytes(): Uint8Array;
  sha256(data: Uint8Array): Promise<Uint8Array>;
};

const started = z.discriminatedUnion("status", [
  z.object({ status: z.literal("sent"), email: z.string().min(3) }),
  z.object({ status: z.enum(["confirmed", "limited", "no_email"]) }),
]);
const peeked = z.object({ state: z.enum(["valid", "expired"]), email: z.string() });

export async function sendBusinessEmailLink(
  deps: BusinessEmailDeps,
  input: { userId: string; orgId: string; origin: string | null; locale: "ar" | "en" },
): Promise<SendLinkResult> {
  if (!input.origin) {
    console.error("business email: no trusted link origin is configured (APP_PUBLIC_ORIGIN)");
    return { status: "unavailable" };
  }
  if (!z.string().uuid().safeParse(input.orgId).success) return { status: "unavailable" };

  const token = deps.randomBytes();
  const hash = byteaHex(await deps.sha256(token));
  const { data, error } = await deps.service.rpc("organization_email_link_start", {
    p_user_id: input.userId,
    p_org_id: input.orgId,
    p_token_hash: hash,
  });
  if (error) {
    if (error.code === "42501") return { status: "forbidden" };
    console.error(`business email: start failed (code ${error.code ?? "unknown"})`);
    return { status: "unavailable" };
  }
  const outcome = started.safeParse(data);
  if (!outcome.success || outcome.data.status === "no_email") return { status: "unavailable" };
  if (outcome.data.status !== "sent") return { status: outcome.data.status };

  const link = new URL("/settings/business-email/confirm", input.origin);
  link.searchParams.set("token", toBase64Url(token));
  const sent = await deps.send(businessEmailMessage(outcome.data.email, link.toString(), input.locale));
  if (sent.ok) return { status: "sent", email: outcome.data.email };
  // nothing reached the person, so the attempt must not use up one of the links they may ask for
  const cancelled = await deps.service.rpc("organization_email_link_cancel", { p_user_id: input.userId, p_token_hash: hash });
  if (cancelled.error) console.error(`business email: cancel failed (code ${cancelled.error.code ?? "unknown"})`);
  return { status: "unavailable" };
}

/** What the confirmation page may show. Opening a link writes nothing. */
export async function peekBusinessEmailLink(deps: Pick<BusinessEmailDeps, "service" | "sha256">, userId: string, token: string): Promise<LinkState> {
  const raw = fromBase64Url(token);
  if (!raw) return { state: "invalid", email: null };
  const { data, error } = await deps.service.rpc("organization_email_link_peek", { p_user_id: userId, p_token_hash: byteaHex(await deps.sha256(raw)) });
  if (error) console.error(`business email: peek failed (code ${error.code ?? "unknown"})`);
  const row = peeked.safeParse(data);
  return row.success ? row.data : { state: "invalid", email: null };
}

/** The press on Confirm. */
export async function confirmBusinessEmailLink(deps: Pick<BusinessEmailDeps, "service" | "sha256">, userId: string, token: unknown): Promise<ConfirmLinkResult> {
  const raw = typeof token === "string" ? fromBase64Url(token) : null;
  if (!raw) return "invalid";
  const { data, error } = await deps.service.rpc("organization_email_link_confirm", { p_user_id: userId, p_token_hash: byteaHex(await deps.sha256(raw)) });
  if (error) {
    console.error(`business email: confirmation failed (code ${error.code ?? "unknown"})`);
    return "unavailable";
  }
  return data === "confirmed" || data === "expired" ? data : "invalid";
}

function businessEmailMessage(to: string, link: string, locale: "ar" | "en") {
  return confirmationMessage(to, link, locale, locale === "ar"
    ? {
        subject: "أكّد بريد نشاطك على علاء الدين",
        intro: "هذا البريد مكتوب كبريد لنشاط تجاري على علاء الدين، وطلب صاحب النشاط تأكيده.",
        action: "افتح الرابط وأنت مسجّل الدخول بحساب النشاط، ثم اضغط «تأكيد». الرابط صالح لمدة 30 دقيقة ويُستخدم مرة واحدة.",
        button: "تأكيد بريد النشاط",
        ignore: "إذا لم تطلب ذلك، تجاهل هذه الرسالة ولن يتغيّر شيء.",
      }
    : {
        subject: "Confirm your business email on Aladdin",
        intro: "This address is written as the email of a business on Aladdin, and the business asked to confirm it.",
        action: "Open the link while signed in to the business account, then press Confirm. The link works once and expires in 30 minutes.",
        button: "Confirm business email",
        ignore: "If you did not ask for this, ignore this message and nothing will change.",
      });
}
