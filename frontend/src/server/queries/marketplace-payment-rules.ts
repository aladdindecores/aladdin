import "server-only";
import { z } from "zod";
import type { CentralPaymentRules } from "@/features/legal/central-payment";
import { getServerSupabase } from "@/lib/supabase/server";

const rulesSchema = z.object({
  change_mind_deduct: z.enum(["both", "return_only", "none"]),
  since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/** The payment rules the legal pages print. Null while buyers pay the showroom, or when the rules cannot be read. */
export async function loadPublicPaymentRules(): Promise<CentralPaymentRules | null> {
  const supabase = await getServerSupabase();
  const { data, error } = await supabase.rpc("marketplace_public_payment_rules");
  if (!error && data === null) return null;
  const rules = error ? null : rulesSchema.safeParse(data);
  if (!rules?.success) {
    console.error("[legal] payment rules unreadable", error?.code ?? "unexpected shape");
    return null;
  }
  return { changeMind: rules.data.change_mind_deduct, since: rules.data.since };
}
