import { readKashierReconcileSecret } from "@/lib/env/kashier";
import { cardDeps } from "@/server/payments/card-deps";
import { handleCardReconcile } from "@/server/payments/card-payments";

export const dynamic = "force-dynamic";

/** Timers Worker -> app, over its service binding, before it cancels unpaid orders. */
export async function POST(request: Request): Promise<Response> {
  return handleCardReconcile(request, readKashierReconcileSecret(), cardDeps());
}
