import { NextResponse, type NextRequest } from "next/server";
import { cardDeps } from "@/server/payments/card-deps";
import { CARD_ATTEMPT_ID, settleCardAttempt } from "@/server/payments/card-payments";

export const dynamic = "force-dynamic";

/**
 * Where Kashier sends the buyer back. Kashier appends a card token and a signature to the address: none of it is read, and the
 * redirect drops it. The order page then shows what the database says.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ attemptId: string }> }): Promise<Response> {
  const { attemptId } = await params;
  const deps = cardDeps();
  // `card=return` only tells the page to say "not confirmed yet" while the order is unpaid; it confirms nothing
  let path = "/market/orders";
  if (deps && CARD_ATTEMPT_ID.test(attemptId)) {
    try {
      const result = await settleCardAttempt(deps, attemptId, "return");
      if (result.kind !== "unknown") path = `/market/orders/${result.orderId}?card=return`;
    } catch {
      path = "/market/orders?card=return";
      // the webhook or the periodic check settles it
      console.error("kashier return: could not settle");
    }
  }
  const response = NextResponse.redirect(new URL(path, request.nextUrl.origin), 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
