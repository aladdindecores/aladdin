"use server";
import "server-only";
import { headers } from "next/headers";
import { clientIpFrom } from "@/server/auth/turnstile";
import { getCurrentUser } from "@/server/auth/session";
import { getPhoneVerificationService } from "@/server/phone-verification/runtime";

/**
 * Phone verification for the signed-in account's EXISTING primary phone (Phase B1). Disabled by default: with the feature
 * flag off these return `unavailable` and touch nothing.
 *
 * The account is ALWAYS the authenticated session user - these actions accept no user id, phone number or "verified" flag
 * from the client. Results are deliberately coarse (no ownership, number or delivery detail). The destination number never
 * leaves the server and the code is never returned.
 */
export type PhoneVerificationActionResult =
  | { status: "sent"; challengeId: string; expiresAt: string; resendAvailableAt: string }
  | { status: "verified" | "invalid" | "already_verified" | "unavailable" }
  | { status: "rate_limited"; retryAfterSeconds: number };

async function callerIp(): Promise<string | null> {
  const h = await headers();
  // Behind Cloudflare the connecting address is set by the edge; a client-supplied X-Forwarded-For is never trusted.
  return clientIpFrom((name) => (name === "x-forwarded-for" ? h.get("cf-connecting-ip") : null));
}

export async function startPrimaryPhoneVerification(): Promise<PhoneVerificationActionResult> {
  try {
    const service = getPhoneVerificationService();
    if (!service) return { status: "unavailable" };
    const user = await getCurrentUser();
    if (!user) return { status: "unavailable" };
    return await service.start(user.id, await callerIp());
  } catch {
    return { status: "unavailable" }; // no configuration, network or database detail escapes
  }
}

export async function verifyPrimaryPhone(challengeId: string, code: string): Promise<PhoneVerificationActionResult> {
  try {
    const service = getPhoneVerificationService();
    if (!service) return { status: "unavailable" };
    const user = await getCurrentUser();
    if (!user) return { status: "unavailable" };
    return await service.verify(user.id, String(challengeId), String(code), await callerIp());
  } catch {
    return { status: "unavailable" };
  }
}

const E164 = /^\+[1-9][0-9]{7,14}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A number of the business the signed-in person manages. The person is the session user; the database re-checks that they
 * still manage `orgId` (org.manage or branch.manage) at start and at verify. The number is not a sign-in method.
 */
export async function startBusinessPhoneVerification(orgId: string, e164: string): Promise<PhoneVerificationActionResult> {
  try {
    if (!UUID.test(String(orgId)) || !E164.test(String(e164))) return { status: "unavailable" };
    const service = getPhoneVerificationService();
    const user = await getCurrentUser();
    if (!service || !user) return { status: "unavailable" };
    return await service.startBusiness(user.id, String(orgId), String(e164), await callerIp());
  } catch {
    return { status: "unavailable" };
  }
}

export async function verifyBusinessPhone(orgId: string, challengeId: string, code: string): Promise<PhoneVerificationActionResult> {
  try {
    if (!UUID.test(String(orgId))) return { status: "unavailable" };
    const service = getPhoneVerificationService();
    const user = await getCurrentUser();
    if (!service || !user) return { status: "unavailable" };
    return await service.verifyBusiness(user.id, String(orgId), String(challengeId), String(code), await callerIp());
  } catch {
    return { status: "unavailable" };
  }
}

/** Another recipient number of the signed-in person, kept apart from the sign-in number. */
export async function startExtraPhoneVerification(e164: string): Promise<PhoneVerificationActionResult> {
  try {
    if (!E164.test(String(e164))) return { status: "unavailable" };
    const service = getPhoneVerificationService();
    const user = await getCurrentUser();
    if (!service || !user) return { status: "unavailable" };
    return await service.startExtra(user.id, String(e164), await callerIp());
  } catch {
    return { status: "unavailable" };
  }
}

export async function verifyExtraPhone(challengeId: string, code: string): Promise<PhoneVerificationActionResult> {
  try {
    const service = getPhoneVerificationService();
    const user = await getCurrentUser();
    if (!service || !user) return { status: "unavailable" };
    return await service.verifyExtra(user.id, String(challengeId), String(code), await callerIp());
  } catch {
    return { status: "unavailable" };
  }
}
