"use client";

import { useI18n } from "@/lib/i18n/context";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LabeledField, Textarea } from "@/components/ui/controls";
import { CheckIcon, XIcon } from "@/components/ui/icons";
import { Badge, Card, SectionTitle } from "@/components/ui/primitives";
import { revokeVerificationAction, setAccountApprovalAction } from "@/server/actions/admin-account-review";

export type AccountReviewState = { approved: boolean; verified: boolean };

/**
 * The two separate Admin decisions about ONE account (a person or an organization):
 *  - Account approval  : decides whether the account appears in the directory.
 *  - Verification      : only the "verified" badge; taking it back never hides the account.
 * Both buttons are thin shells over server actions that call one self-guarding RPC each; the database enforces
 * authority, writes the audit entry and notifies the owner. Opening a verification request and approving or rejecting it
 * stay with the Verify / Reject controls in the page header.
 */
export function AccountReviewCards({
  subjectType,
  subjectId,
  state,
}: {
  subjectType: "user" | "organization";
  subjectId: string;
  state: AccountReviewState;
}) {
  const { t } = useI18n();
  const hidden = (
    <>
      <input type="hidden" name="subjectType" value={subjectType} />
      <input type="hidden" name="subjectId" value={subjectId} />
    </>
  );
  const reason = (id: string) => (
    <LabeledField label={t("admin.accountReview.reasonLabel")} htmlFor={id}>
      <Textarea id={id} name="reason" rows={2} maxLength={500} />
    </LabeledField>
  );

  return (
    <section aria-label={t("admin.accountReview.title")} className="grid gap-md tablet:grid-cols-2" data-testid="account-review">
      <Card className="flex flex-col gap-sm">
        <div className="flex items-center justify-between gap-sm">
          <SectionTitle>{t("admin.accountReview.approvalTitle")}</SectionTitle>
          <Badge tone={state.approved ? "success" : "neutral"}>
            {t(state.approved ? "admin.accountReview.approvalOn" : "admin.accountReview.approvalOff")}
          </Badge>
        </div>
        <p className="text-label text-fg-muted">{t("admin.accountReview.approvalHint")}</p>
        <div className="flex flex-wrap gap-sm">
          {state.approved ? (
            <ConfirmDialog
              trigger={t("admin.accountReview.revokeApproval")}
              triggerVariant="danger"
              triggerIcon={<XIcon size={16} />}
              title={t("admin.accountReview.revokeApprovalDialogTitle")}
              body={t("admin.accountReview.revokeApprovalDialogBody")}
              confirmLabel={t("admin.accountReview.revokeApproval")}
              confirmVariant="danger"
              formAction={setAccountApprovalAction}
            >
              {hidden}
              <input type="hidden" name="approved" value="false" />
              {reason(`approval-reason-${subjectId}`)}
            </ConfirmDialog>
          ) : (
            <ConfirmDialog
              trigger={t("admin.accountReview.approve")}
              triggerVariant="accent"
              triggerIcon={<CheckIcon size={16} />}
              title={t("admin.accountReview.approveDialogTitle")}
              body={t("admin.accountReview.approveDialogBody")}
              confirmLabel={t("admin.accountReview.approve")}
              confirmVariant="accent"
              formAction={setAccountApprovalAction}
            >
              {hidden}
              <input type="hidden" name="approved" value="true" />
            </ConfirmDialog>
          )}
        </div>
      </Card>
      <Card className="flex flex-col gap-sm">
        <div className="flex items-center justify-between gap-sm">
          <SectionTitle>{t("admin.accountReview.verificationTitle")}</SectionTitle>
          <Badge tone={state.verified ? "success" : "neutral"}>
            {t(state.verified ? "admin.accountReview.verificationOn" : "admin.accountReview.verificationOff")}
          </Badge>
        </div>
        <p className="text-label text-fg-muted">{t("admin.accountReview.verificationHint")}</p>
        {state.verified ? (
          <div className="flex flex-wrap gap-sm">
            <ConfirmDialog
              trigger={t("admin.accountReview.revokeVerification")}
              triggerVariant="danger"
              triggerIcon={<XIcon size={16} />}
              title={t("admin.accountReview.revokeVerificationDialogTitle")}
              body={t("admin.accountReview.revokeVerificationDialogBody")}
              confirmLabel={t("admin.accountReview.revokeVerification")}
              confirmVariant="danger"
              formAction={revokeVerificationAction}
            >
              {hidden}
              {reason(`verification-reason-${subjectId}`)}
            </ConfirmDialog>
          </div>
        ) : null}
      </Card>
    </section>
  );
}
