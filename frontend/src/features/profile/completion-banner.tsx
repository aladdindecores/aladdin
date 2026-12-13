import { ArrowUpRightIcon, ShieldIcon } from "@/components/ui/icons";
import { ButtonLink } from "@/components/ui/controls";

/**
 * The one profile-completion banner (Engineer and Personal homes). The percentage is always
 * `my_profile_completion()`'s; nothing here re-derives it.
 */
export function CompletionBanner({ percent, ar, title, body, href }: {
  percent: number;
  ar: boolean;
  title: string;
  body: string;
  href: string;
}) {
  if (percent >= 100) return null;
  return (
    <section
      aria-labelledby="complete-profile-heading"
      className="engineer-completion flex flex-wrap items-center gap-md rounded-md border border-strong bg-surface p-md"
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-sm bg-accent-solid text-on-accent">
        <ShieldIcon size={24} />
      </span>
      <div className="min-w-0 flex-1 basis-64">
        <h2 id="complete-profile-heading" className="text-body font-semibold">{title}</h2>
        <p className="mt-1 text-label text-fg-secondary">{body}</p>
        <div
          role="progressbar"
          aria-label={ar ? "اكتمال الملف" : "Profile completeness"}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="mt-3 flex max-w-lg gap-1"
        >
          {Array.from({ length: 10 }, (_, index) => (
            <span
              key={index}
              className={`h-1 flex-1 rounded-pill ${index < Math.floor(percent / 10) ? "bg-accent-solid" : "bg-surface-2"}`}
            />
          ))}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <span className="text-label tabular-nums text-fg-secondary">
          <bdi dir="ltr">{percent}%</bdi> {ar ? "مكتمل" : "complete"}
        </span>
        <ButtonLink href={href} variant="accent">
          {ar ? "أكمل ملفك الشخصي الآن" : "Complete your profile now"}
          <ArrowUpRightIcon size={16} />
        </ButtonLink>
      </div>
    </section>
  );
}
