import type { BusinessAnswers } from "@/server/queries/onboarding";
import { validBusinessPhone } from "./business-details";

/**
 * Business setup shows what sign-up already gave, so nothing is asked twice: the name typed there is the business name,
 * a verified mobile number is the business number, and the account's e-mail is its e-mail. A resumed draft always wins.
 */
export function prefillBusinessAnswers(
  answers: BusinessAnswers,
  account: { displayName: string | null; verifiedPhone: string | null; email: string | null },
): BusinessAnswers {
  return {
    ...answers,
    displayName: answers.displayName || account.displayName,
    contactPhone: answers.contactPhone || (validBusinessPhone(account.verifiedPhone) ? account.verifiedPhone : null),
    contactEmail: answers.contactEmail || account.email,
  };
}
