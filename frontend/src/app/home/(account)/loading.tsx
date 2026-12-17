import { Skeleton } from "@/components/ui/primitives";

/**
 * Shown in the body the instant the menu moves between account pages, while the next page's data loads. The menu lives in the layout
 * above, so it never reloads or flashes: only this body is replaced.
 */
export default function AccountLoading() {
  return (
    <div className="flex min-w-0 flex-col gap-lg" aria-busy="true">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="h-56 w-full rounded-xl" />
      <Skeleton className="h-40 w-full rounded-xl" />
    </div>
  );
}
