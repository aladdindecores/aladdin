import "server-only";

import { getServerSupabase } from "@/lib/supabase/server";

export const PROJECT_STAGES = ["planning", "products", "execution", "delivery", "done"] as const;
export const SPACE_TYPES = ["apartment", "villa", "office", "shop", "other"] as const;

export type PersonalProject = {
  id: string;
  title: string;
  space_type: string;
  location: string | null;
  stage: string;
};

/** The caller's own projects, newest change first. RLS returns nobody else's. */
export async function loadPersonalProjects(): Promise<PersonalProject[]> {
  const { data, error } = await (await getServerSupabase())
    .from("personal_projects")
    .select("id, title, space_type, location, stage")
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return data ?? [];
}
