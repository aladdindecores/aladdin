import { cardDeps } from "@/server/payments/card-deps";
import { handleKashierWebhook } from "@/server/payments/card-payments";

export const dynamic = "force-dynamic";

/** Kashier -> app. No session: the signature is the only door, and the payment is then looked up, never read from the body. */
export async function POST(request: Request): Promise<Response> {
  return handleKashierWebhook(request, cardDeps());
}
