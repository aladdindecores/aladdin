"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/context";
import { Card, Badge, InlineError, InlineSuccess, SectionTitle } from "@/components/ui/primitives";
import { Button, Input, LabeledField } from "@/components/ui/controls";
import { BuildingIcon } from "@/components/ui/icons";
import { APPLICATION_ORG_TYPES } from "@/lib/onboarding/account-types";
import type { ApplicationRow, ApplicationStatus } from "@/lib/workspace/applications";
import { CoOwnerSection, type CoOwnerRow } from "./co-owner-section";
import {
  abandonOrganizationApplication,
  submitOrganizationApplication,
  updateApplicationNames,
} from "@/server/actions/organization-application";

const TONE: Record<ApplicationStatus, "neutral" | "info" | "warning" | "danger" | "success"> = {
  draft: "neutral",
  pending_review: "info",
  needs_changes: "warning",
  rejected: "danger",
  approved: "success",
  abandoned: "neutral",
  closed: "neutral",
};

/**
 * The approval status of the account's one business: what the Admin decided, submit / resubmit, the business names,
 * abandoning an unapproved application, and the ownership claim. It is the first block of the verification page.
 */
export function ApplicationStatusSection({ row, coOwners }: { row: ApplicationRow | null; coOwners: CoOwnerRow[] }) {
  const { t } = useI18n();
  if (!row && coOwners.length === 0) return null;

  return (
    <div className="flex flex-col gap-sm" data-testid="application-status">
      {row ? (
        <section className="flex flex-col gap-sm" aria-labelledby="org-application">
          <SectionTitle icon={<BuildingIcon size={16} />}>
            <span id="org-application">{t("orgApplications.title")}</span>
          </SectionTitle>
          {row.status !== "approved" ? (
            <p className="rounded-md border border-strong/70 bg-surface-2/40 p-md text-label text-fg-secondary" data-testid="not-a-workspace-note">
              {t("orgApplications.notWorkspace")}
            </p>
          ) : null}
          <ApplicationCard row={row} />
        </section>
      ) : null}
      {/* Membership is not ownership: only an Admin can verify a co-owner. */}
      <CoOwnerSection rows={coOwners} />
    </div>
  );
}

function typeLabel(t: (k: string) => string, orgType: string | null, fallback: string): string {
  return orgType && (APPLICATION_ORG_TYPES as readonly string[]).includes(orgType)
    ? t(`onboarding.business.orgTypes.${orgType}`)
    : fallback;
}

function ApplicationCard({ row }: { row: ApplicationRow }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const run = (fn: () => Promise<{ ok: boolean; code?: string }>) =>
    start(async () => {
      setError(null);
      const res = await fn();
      if (!res.ok) setError(res.code ?? "orgApplications.error.generic");
      else {
        setConfirming(false);
        router.refresh();
      }
    });

  const editable = row.status === "draft" || row.status === "needs_changes";

  return (
    <div data-testid={`application-${row.status}`}>
    <Card pad="sm" className="flex flex-col gap-sm">
      <div className="flex items-start justify-between gap-md">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="truncate text-body-lg font-medium text-fg">{row.name}</p>
          <p className="text-label text-fg-muted">{typeLabel(t, row.orgType, "")}</p>
        </div>
        <Badge tone={TONE[row.status]}>{t(`orgApplications.status.${row.status}`)}</Badge>
      </div>

      <p className="text-body text-fg-secondary">{t(`orgApplications.statusBody.${row.status}`)}</p>

      {row.reason ? (
        <div className="rounded-md border border-strong/70 bg-surface-2/40 p-sm" data-testid="reviewer-note">
          <p className="text-label font-medium text-fg-muted">{t("orgApplications.reviewerNote")}</p>
          <p className="break-words text-body text-fg">{row.reason}</p>
        </div>
      ) : null}

      {editable ? <NamesForm orgId={row.organizationId} onDone={() => router.refresh()} /> : null}

      {error ? <InlineError>{t(error)}</InlineError> : null}

      <div className="flex flex-wrap items-center gap-sm">
        {row.canSubmit ? (
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={pending}
            onClick={() => run(() => submitOrganizationApplication(row.organizationId))}
          >
            {row.status === "needs_changes" ? t("orgApplications.actions.resubmit") : t("orgApplications.actions.submit")}
          </Button>
        ) : null}
        {row.canAbandon && !confirming ? (
          <Button type="button" variant="danger" size="sm" disabled={pending} onClick={() => setConfirming(true)}>
            {t("orgApplications.actions.abandon")}
          </Button>
        ) : null}
      </div>

      {confirming ? (
        <div className="flex flex-col gap-sm rounded-md border border-danger/40 bg-danger/5 p-sm" role="alertdialog" aria-label={t("orgApplications.actions.abandon")}>
          <p className="text-body text-fg">{t("orgApplications.actions.abandonConfirm")}</p>
          <div className="flex gap-sm">
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={pending}
              onClick={() => run(() => abandonOrganizationApplication(row.organizationId))}
            >
              {t("orgApplications.actions.abandonYes")}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => setConfirming(false)}>
              {t("orgApplications.actions.keep")}
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
    </div>
  );
}

function NamesForm({ orgId, onDone }: { orgId: string; onDone: () => void }) {
  const { t } = useI18n();
  const [pending, start] = useTransition();
  const [ar, setAr] = useState("");
  const [en, setEn] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  return (
    <form
      className="flex flex-col gap-sm"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await updateApplicationNames({ orgId, nameAr: ar, nameEn: en });
          setMsg(res.ok ? { ok: true, text: t("orgApplications.names.saved") } : { ok: false, text: t(res.code ?? "orgApplications.error.generic") });
          if (res.ok) onDone();
        });
      }}
    >
      <p className="text-label font-medium text-fg-muted">{t("orgApplications.names.heading")}</p>
      <div className="grid gap-sm tablet:grid-cols-2">
        <LabeledField label={t("orgApplications.names.ar")} htmlFor={`nar-${orgId}`}>
          <Input id={`nar-${orgId}`} dir="rtl" value={ar} maxLength={120} onChange={(e) => setAr(e.target.value)} />
        </LabeledField>
        <LabeledField label={t("orgApplications.names.en")} htmlFor={`nen-${orgId}`}>
          <Input id={`nen-${orgId}`} dir="ltr" value={en} maxLength={120} onChange={(e) => setEn(e.target.value)} />
        </LabeledField>
      </div>
      <div>
        <Button type="submit" variant="outline" size="sm" disabled={pending || (!ar.trim() && !en.trim())}>
          {t("orgApplications.names.save")}
        </Button>
      </div>
      {msg ? msg.ok ? <InlineSuccess>{msg.text}</InlineSuccess> : <InlineError>{msg.text}</InlineError> : null}
    </form>
  );
}
