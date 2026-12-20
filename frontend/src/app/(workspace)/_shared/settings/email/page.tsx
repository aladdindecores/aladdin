import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ChevronLeftIcon } from "@/components/ui/icons";
import { EmailChange } from "@/features/engineer/email-change";
import { isCraftsmanLoginAlias, userFacingEmail } from "@/lib/auth/craftsman-login-alias";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { moduleBase } from "@/lib/workspace/module-base";
import { getCurrentUser } from "@/server/auth/session";
import "@/features/engineer/settings.css";

export const dynamic = "force-dynamic";

/** `/<type>/settings/email`: a business account changes its sign-in e-mail under its own account type's address. */
export default async function BusinessSignInEmailPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/auth/sign-in");
  const ar = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value) === "ar";
  return (
    <div className="engineer-settings engineer-subpage">
      <section className="engineer-settings-panel">
        <Link href={`${await moduleBase()}/settings`} className="engineer-contact-back">
          <ChevronLeftIcon size={16} />
          {ar ? "الرجوع إلى الإعدادات" : "Back to Settings"}
        </Link>
        <header>
          <div>
            <h2>{ar ? "بريد تسجيل الدخول" : "Sign-in email"}</h2>
            <p>{ar ? "لتغييره نتحقق من كلمة المرور ثم نرسل رمزًا إلى بريدك الحالي ورمزًا إلى البريد الجديد." : "To change it we check your password, then send one code to your current email and one to the new one."}</p>
          </div>
        </header>
        <div className="engineer-settings-group">
          <div className="engineer-contact-current">
            <span>{ar ? "بريدك الحالي" : "Current email"}</span>
            <strong dir="ltr">{userFacingEmail(user.email) ?? "—"}</strong>
          </div>
          {isCraftsmanLoginAlias(user.email) ? (
            <p className="engineer-contact-empty">{ar ? "حسابك مسجّل برقم الهاتف، ولا يوجد بريد لتغييره." : "Your account is registered with a phone number, so there is no email to change."}</p>
          ) : (
            <EmailChange ar={ar} />
          )}
        </div>
      </section>
    </div>
  );
}
