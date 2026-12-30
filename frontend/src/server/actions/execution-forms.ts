"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getServerSupabase } from "@/lib/supabase/server";
import * as execution from "@/server/actions/execution";
import { mapExecutionError, isStaleVersion } from "@/server/actions/error-mapping";
import { moduleBase } from "@/lib/workspace/module-base";

/**
 * Server Actions the execution (order/project) forms bind to. They translate
 * FormData → the typed server-only execution helpers (which forward the caller
 * JWT to the RPCs). No authorization decision is made here — the database decides
 * and we map its outcome to a translation KEY. Errors are never swallowed.
 */

type DB = Awaited<ReturnType<typeof getServerSupabase>>;

export type FormState = {
  ok: boolean;
  code?: string;
  fieldErrors?: Record<string, string>;
};

function str(fd: FormData, key: string): string | undefined {
  const v = fd.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

// ===========================================================================
// Orders
// ===========================================================================
export async function createOrderAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const quotationId = str(fd, "quotationId");
  if (!quotationId) return { ok: false, code: "states.genericRetry" };
  const supabase = await getServerSupabase();
  let orderId: string;
  try {
    orderId = await execution.createOrderFromQuotation(supabase, quotationId);
  } catch (e) {
    return { ok: false, code: mapExecutionError(e) };
  }
  revalidatePath(`${b2b}/orders`);
  redirect(`${b2b}/orders/${orderId}?created=1`);
}

export async function startOrderAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const orderId = str(fd, "orderId");
  const version = Number(str(fd, "expectedVersion"));
  if (!orderId || !Number.isInteger(version)) return { ok: false, code: "states.genericRetry" };
  const supabase = await getServerSupabase();
  try {
    await execution.startOrder(supabase, orderId, version);
  } catch (e) {
    if (isStaleVersion(e)) return { ok: false, code: "execution.errors.conflict" };
    return { ok: false, code: mapExecutionError(e) };
  }
  revalidatePath(`${b2b}/orders/${orderId}`);
  revalidatePath(`${b2b}/orders`);
  return { ok: true, code: "execution.flash.orderStarted" };
}

/** The steps after the start of an order share everything but the call: an id, the version on the screen, the same refresh. */
async function orderStep(fd: FormData, code: string, step: (supabase: DB, orderId: string, version: number) => Promise<unknown>): Promise<FormState> {
  const orderId = str(fd, "orderId");
  const version = Number(str(fd, "expectedVersion"));
  if (!orderId || !Number.isInteger(version)) return { ok: false, code: "states.genericRetry" };
  const b2b = await moduleBase();
  try {
    await step(await getServerSupabase(), orderId, version);
  } catch (e) {
    return { ok: false, code: mapExecutionError(e) };
  }
  revalidatePath(`${b2b}/orders/${orderId}`);
  revalidatePath(`${b2b}/orders`);
  return { ok: true, code };
}

export async function markOrderDeliveredAction(_p: FormState, fd: FormData): Promise<FormState> {
  return orderStep(fd, "execution.flash.orderDelivered", execution.markOrderDelivered);
}

export async function confirmOrderReceiptAction(_p: FormState, fd: FormData): Promise<FormState> {
  return orderStep(fd, "execution.flash.orderReceived", execution.confirmOrderReceipt);
}

export async function reportOrderIssueAction(_p: FormState, fd: FormData): Promise<FormState> {
  const note = str(fd, "note") ?? "";
  // The database counts characters, not UTF-16 units; it has the last word.
  if ([...note].length < 3 || [...note].length > 1000) return { ok: false, fieldErrors: { note: "execution.validation.issueNote" } };
  return orderStep(fd, "execution.flash.issueReported", (supabase, orderId, version) => execution.reportOrderIssue(supabase, orderId, version, note));
}

export async function cancelOrderAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const orderId = str(fd, "orderId");
  if (!orderId) return { ok: false, code: "states.genericRetry" };
  const supabase = await getServerSupabase();
  try {
    await execution.cancelOrder(supabase, orderId);
  } catch (e) {
    return { ok: false, code: mapExecutionError(e) };
  }
  revalidatePath(`${b2b}/orders/${orderId}`);
  revalidatePath(`${b2b}/orders`);
  return { ok: true, code: "execution.flash.orderCancelled" };
}

// ===========================================================================
// Projects
// ===========================================================================
export async function createProjectAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const orderId = str(fd, "orderId");
  const title = str(fd, "title");
  if (!orderId) return { ok: false, code: "states.genericRetry" };
  if (!title) return { ok: false, fieldErrors: { title: "execution.validation.titleRequired" } };
  const start = str(fd, "startDate");
  const target = str(fd, "targetDate");
  if (start && target && target < start) {
    return { ok: false, fieldErrors: { targetDate: "execution.validation.targetAfterStart" } };
  }

  const supabase = await getServerSupabase();
  let projectId: string;
  try {
    projectId = await execution.createProjectFromOrder(supabase, {
      orderId,
      title,
      location: str(fd, "location"),
      description: str(fd, "description"),
      startDate: start,
      targetDate: target,
    });
  } catch (e) {
    return { ok: false, code: mapExecutionError(e) };
  }
  revalidatePath(`${b2b}/projects`);
  revalidatePath(`${b2b}/orders/${orderId}`);
  redirect(`${b2b}/projects/${projectId}?created=1`);
}

export async function activateProjectAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const projectId = str(fd, "projectId");
  const version = Number(str(fd, "expectedVersion"));
  if (!projectId || !Number.isInteger(version)) return { ok: false, code: "states.genericRetry" };
  const supabase = await getServerSupabase();
  try {
    await execution.activateProject(supabase, projectId, version);
  } catch (e) {
    if (isStaleVersion(e)) return { ok: false, code: "execution.errors.conflict" };
    return { ok: false, code: mapExecutionError(e) };
  }
  revalidatePath(`${b2b}/projects/${projectId}`);
  revalidatePath(`${b2b}/projects`);
  return { ok: true, code: "execution.flash.projectActivated" };
}

export async function completeProjectAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const projectId = str(fd, "projectId");
  const version = Number(str(fd, "expectedVersion"));
  if (!projectId || !Number.isInteger(version)) return { ok: false, code: "states.genericRetry" };
  const supabase = await getServerSupabase();
  try {
    await execution.completeProject(supabase, projectId, version);
  } catch (e) {
    if (isStaleVersion(e)) return { ok: false, code: "execution.errors.conflict" };
    return { ok: false, code: mapExecutionError(e) };
  }
  revalidatePath(`${b2b}/projects/${projectId}`);
  revalidatePath(`${b2b}/projects`);
  return { ok: true, code: "execution.flash.projectCompleted" };
}
