import "server-only";
import { readKashierEnv } from "@/lib/env/kashier";
import { getCardPaymentAdminClient } from "@/lib/supabase/admin-server";
import type { CardDeps } from "./card-payments";

/** null = card payments are not available here: no keys, or keys that do not fit together. */
export function cardDeps(): CardDeps | null {
  try {
    const config = readKashierEnv();
    return config ? { config, db: getCardPaymentAdminClient() } : null;
  } catch (error) {
    // the message names variables only
    console.error(error instanceof Error ? error.message : "card payments are not configured");
    return null;
  }
}
