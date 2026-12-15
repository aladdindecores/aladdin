"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CloudUpload } from "lucide-react";
import { Button } from "@/components/ui/controls";
import { GalleryDialog } from "./gallery-dialog";

/**
 * The upload button of the gallery page. It opens the same pop-up the product form uses, so images, PDFs and videos are
 * added the same way everywhere. Nothing is picked here: closing the pop-up refreshes the page (and `onClose` lets a
 * browser reload its own list).
 */
export function GalleryUploadLauncher({
  organizationId,
  kind,
  withVideos = false,
  label,
  onClose,
}: {
  organizationId: string;
  kind: "image" | "pdf";
  withVideos?: boolean;
  label: string;
  onClose?: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    onClose?.();
    router.refresh();
  };
  return (
    <>
      <Button variant="accent" size="sm" onClick={() => setOpen(true)}>
        <CloudUpload aria-hidden className="size-4" />
        {label}
      </Button>
      {open ? (
        <GalleryDialog
          organizationId={organizationId}
          max={1}
          kind={kind}
          onPick={() => undefined}
          onClose={close}
          withVideos={withVideos}
          onPickVideo={withVideos ? () => undefined : undefined}
        />
      ) : null}
    </>
  );
}
