import Link from "next/link";
import { Card, Field, SectionTitle } from "@/components/ui/primitives";
import { SubmitButton } from "@/components/ui/controls";
import { LanguageSwitch, ThemeSwitch } from "@/components/layout/switchers";
import { HelpIcon, SettingsIcon, ShieldIcon, UserIcon } from "@/components/ui/icons";
import { cn } from "@/lib/ui/cn";
import { getMessages, type TranslateFn } from "@/lib/i18n/translate";
import type { Locale } from "@/lib/i18n/locales";
import { signOut } from "@/server/actions/auth";
import type { MyIdentity, ProfileCompletion } from "@/server/queries/profile-identity";
import { IdentityCard } from "@/features/settings/identity-card";
import { CompleteProfileCard } from "@/features/profile/complete-profile-card";
import type { SignInMethod } from "@/features/settings/personal-settings";
import { HomeSection } from "@/features/home/parts";

export const CONSUMER_SETTINGS_SECTIONS = ["account", "appearance", "support"] as const;
export type ConsumerSettingsSection = (typeof CONSUMER_SETTINGS_SECTIONS)[number];

const ICONS: Record<ConsumerSettingsSection, React.ComponentType<{ size?: number }>> = { account: UserIcon, appearance: SettingsIcon, support: HelpIcon };

/** An unknown `?section=` falls back to the first section. */
export function resolveConsumerSection(raw: string | undefined): ConsumerSettingsSection {
  return CONSUMER_SETTINGS_SECTIONS.find((s) => s === raw) ?? CONSUMER_SETTINGS_SECTIONS[0];
}

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
const buttonLink = "inline-flex min-h-9 w-fit items-center gap-2 rounded-sm border border-strong px-md py-1.5 text-label font-medium text-fg hover:bg-surface-2";

/**
 * `/home/settings` for a personal (consumer) account, laid out as the showroom's Settings: a title, a section list beside the
 * content (a row on small screens) and one section shown at a time. It composes the same authorities the previous page did - the
 * shared identity card, the language and theme switches, the sign-in text and sign-out - and adds none.
 */
export function ConsumerSettings({
  locale, t, section: rawSection, identity, completion, moduleRoot = "/home", signInEmail, signInMethod, theme,
}: {
  locale: Locale;
  t: TranslateFn;
  section?: string;
  identity: MyIdentity | null;
  completion: ProfileCompletion | null;
  moduleRoot?: string;
  /** Already masked (or null when the auth read failed) - never the raw address. */
  signInEmail: string | null;
  signInMethod: SignInMethod;
  theme: "light" | "dark";
}) {
  const ar = locale === "ar";
  const m = getMessages(locale);
  const section = resolveConsumerSection(rawSection);
  const labels: Record<ConsumerSettingsSection, string> = {
    account: ar ? "الحساب الشخصي" : "Personal account",
    appearance: ar ? "المظهر واللغة" : "Appearance & language",
    support: ar ? "الدعم" : "Support",
  };

  return (
    <div className="flex flex-col gap-lg pb-16 tablet:pb-0" data-testid="personal-settings">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-headline text-fg">{t("personalSettings.title")}</h1>
        <p className="text-body text-fg-secondary">{ar ? "حسابك الشخصي، واللغة والمظهر، وطريقة تسجيل الدخول." : "Your personal account, language and appearance, and how you sign in."}</p>
      </div>

      <div className="grid min-w-0 gap-lg desktop:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-label={ar ? "أقسام الإعدادات" : "Settings sections"} className="min-w-0">
          <ul className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] desktop:mx-0 desktop:flex-col desktop:overflow-visible desktop:px-0 desktop:pb-0 [&::-webkit-scrollbar]:hidden">
            {CONSUMER_SETTINGS_SECTIONS.map((key) => {
              const Icon = ICONS[key];
              const active = key === section;
              return (
                <li key={key} className="shrink-0 desktop:shrink">
                  <Link
                    href={`/home/settings?section=${key}`}
                    aria-current={active ? "page" : undefined}
                    data-testid={`settings-nav-${key}`}
                    className={cn(
                      "flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-label font-medium transition-colors",
                      active ? "bg-accent-solid/15 text-accent" : "bg-surface text-fg-secondary hover:bg-surface-2/60 hover:text-fg",
                      focusRing,
                    )}
                  >
                    <Icon size={16} />
                    {labels[key]}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex min-w-0 flex-col gap-lg [&>*]:min-w-0" data-testid={`settings-section-${section}`}>
          {section === "account" ? (
            <>
              {completion ? <CompleteProfileCard completion={completion} moduleRoot={moduleRoot} /> : null}
              {identity ? <HomeSection title={t("profileIdentity.title")}><IdentityCard identity={identity} /></HomeSection> : null}
              <Card>
                <SectionTitle icon={<ShieldIcon size={18} />}>{t("personalSettings.account.title")}</SectionTitle>
                <div className="mt-md flex flex-col gap-sm">
                  {signInEmail ? <Field label={t("personalSettings.account.signInContact")}><span dir="ltr">{signInEmail}</span></Field> : null}
                  <p className="text-body text-fg-secondary">
                    {signInMethod === "phone_password" ? t("personalSettings.account.signInBodyPhonePassword") : t("personalSettings.account.signInBody")}
                  </p>
                  <form action={signOut} className="border-t pt-sm">
                    <SubmitButton variant="outline" pendingLabel={t("common.saving")}>{t("personalSettings.account.signOut")}</SubmitButton>
                  </form>
                </div>
              </Card>
            </>
          ) : null}
          {section === "appearance" ? (
            <Card>
              <SectionTitle icon={<SettingsIcon size={18} />}>{t("personalSettings.preferences.title")}</SectionTitle>
              <div className="mt-md flex flex-col gap-md">
                <div className="flex flex-wrap items-center justify-between gap-sm">
                  <div className="min-w-0"><p className="text-body-lg text-fg">{t("nav.language")}</p><p className="text-label text-fg-muted">{t("personalSettings.preferences.languageHint")}</p></div>
                  <LanguageSwitch />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-sm border-t pt-md">
                  <div className="min-w-0"><p className="text-body-lg text-fg">{t("nav.theme")}</p><p className="text-label text-fg-muted">{t("personalSettings.preferences.themeHint")}</p></div>
                  <ThemeSwitch current={theme} />
                </div>
              </div>
            </Card>
          ) : null}
          {section === "support" ? (
            <Card>
              <SectionTitle icon={<HelpIcon size={18} />}>{m.settings.support}</SectionTitle>
              <div className="mt-md flex flex-wrap items-center justify-between gap-md">
                <p className="min-w-0 flex-1 basis-72 text-body text-fg-secondary">{m.settings.supportBody}</p>
                <Link href="/auth/support" className={buttonLink}>{m.settings.supportLink}</Link>
              </div>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
