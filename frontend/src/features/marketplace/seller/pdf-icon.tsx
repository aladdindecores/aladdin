import { cn } from "@/lib/ui/cn";
import css from "./pdf-icon.module.css";

/** The PDF file mark used across the seller screens: a folded sheet with a terracotta "PDF" band. Sized by `className`. */
export function PdfIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 72" aria-hidden="true" focusable="false" className={cn(css.icon, className)}>
      <path className={css.sheet} d="M12 3h28l20 20v42a5 5 0 0 1-5 5H12a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5z" />
      <path className={css.fold} d="M40 3v15a5 5 0 0 0 5 5h15z" />
      <path className={css.band} d="M7 40h53v25a5 5 0 0 1-5 5H12a5 5 0 0 1-5-5z" />
      <text x="33.5" y="62" textAnchor="middle" className={css.label}>PDF</text>
    </svg>
  );
}
