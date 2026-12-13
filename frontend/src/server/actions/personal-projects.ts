"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getServerSupabase } from "@/lib/supabase/server";

const PAGE = "/home/discover/projects";

/** The database decides ownership and validity (`personal_project_save` / `_delete`); this only forwards the form. */
function finish(failed: boolean): never {
  if (failed) redirect(`${PAGE}?error=1`);
  revalidatePath("/home");
  revalidatePath(PAGE);
  redirect(PAGE);
}

export async function savePersonalProjectAction(fd: FormData): Promise<void> {
  const text = (name: string) => String(fd.get(name) ?? "");
  const { error } = await (await getServerSupabase()).rpc("personal_project_save", {
    // A null id creates; the generated type does not express the nullable argument.
    p_id: (text("id") || null) as string,
    p_title: text("title"),
    p_space_type: text("space_type"),
    p_location: text("location"),
    p_stage: text("stage") || "planning",
  });
  finish(Boolean(error));
}

export async function deletePersonalProjectAction(fd: FormData): Promise<void> {
  const { error } = await (await getServerSupabase()).rpc("personal_project_delete", { p_id: String(fd.get("id") ?? "") });
  finish(Boolean(error));
}
