import Link from "next/link";
import { BuildingIcon, UserIcon } from "@/components/ui/icons";

/**
 * One login, one business (no switcher): the header names the business, and an employee — the only one with both a
 * personal account and a business — gets one plain link each way.
 */
const crumbClass = "flex h-7 min-w-0 max-w-32 items-center gap-1.5 rounded-sm px-2 text-label font-medium text-fg tablet:max-w-56 desktop:max-w-none";
const linkClass = `${crumbClass} transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus`;

export function BusinessNameCrumb({ name }: { name: string }) {
  return (
    <span data-testid="business-name" className={crumbClass} title={name}>
      <BuildingIcon size={16} className="shrink-0 text-fg-muted" />
      <span dir="auto" className="truncate">{name}</span>
    </span>
  );
}

export function MemberDashboardLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} data-testid="member-dashboard-link" className={linkClass} title={label}>
      <BuildingIcon size={16} className="shrink-0 text-fg-muted" />
      <span className="truncate">{label}</span>
    </Link>
  );
}

export function MemberAccountLink({ label }: { label: string }) {
  return (
    <Link href="/home" data-testid="member-account-link" className={linkClass}>
      <UserIcon size={16} className="shrink-0 text-fg-muted" />
      <span className="truncate">{label}</span>
    </Link>
  );
}
