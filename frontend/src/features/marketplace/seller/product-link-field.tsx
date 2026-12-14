"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/controls";
import { ExternalLink, Link2 } from "lucide-react";
import { cn } from "@/lib/ui/cn";
import media from "./product-media.module.css";
import { productLinkUrl } from "@/lib/marketplace/product-link";

/** The product's public link, built on the site address the seller is on, with a copy button. Read only. */
export function ProductLinkField({ code }: { code: string }) {
  const { t } = useI18n();
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => setOrigin(window.location.origin), []);
  const url = origin ? productLinkUrl(origin, code) : "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // the field stays selectable: the seller can copy by hand
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <span aria-hidden="true" className="text-accent"><Link2 size={15} /></span>
        <label htmlFor="product-link" className="text-label font-medium text-fg-secondary">
          {t("marketplaceSeller.link.title")}
        </label>
      </div>
      <div className="flex gap-sm">
        <a
          id="product-link"
          aria-label={t("marketplaceSeller.link.title")}
          href={url || undefined}
          target="_blank"
          rel="noopener noreferrer"
          dir="ltr"
          className={cn(media.linkBox, "flex min-h-11 min-w-0 flex-1 items-center gap-2 px-md text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}
        >
          <span className="truncate">{url}</span>
          <ExternalLink size={15} aria-hidden="true" className="shrink-0" />
        </a>
        <Button variant="outline" disabled={!url} onClick={() => void copy()}>
          {copied ? t("marketplaceSeller.link.copied") : t("marketplaceSeller.link.copy")}
        </Button>
      </div>
      <p className="text-label text-fg-muted">{t("marketplaceSeller.link.hint")}</p>
    </div>
  );
}
