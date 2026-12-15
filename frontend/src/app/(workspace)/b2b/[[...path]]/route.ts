import { NextResponse, type NextRequest } from "next/server";
import { loadRequestWorkspaceContext } from "@/server/queries/request-workspace";
import { ownAddressOf } from "@/lib/workspace/showroom-routes";

export const dynamic = "force-dynamic";

/**
 * /b2b is no longer a module (ADR-0045): each business account works under its own address. This handler only forwards an
 * old link, bookmark or `redirect("/b2b/...")` to the same page of the caller's own module, and answers 404 where that
 * account has no such page. It renders nothing.
 */
export async function GET(request: NextRequest) {
  const workspace = await loadRequestWorkspaceContext();
  const { pathname, search } = request.nextUrl;
  const own = workspace.active ? ownAddressOf(workspace.active.orgType, pathname + search) : null;
  if (own) return NextResponse.redirect(new URL(own, request.url));
  // No business to work in (signed out, or Personal only): the account-safe home resolves it.
  if (!workspace.active) return NextResponse.redirect(new URL("/home", request.url));
  return new NextResponse("Not found", { status: 404 });
}
