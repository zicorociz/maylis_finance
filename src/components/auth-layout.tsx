import type { ReactNode } from "react";
import { ArrowLeftRight, Landmark, Wallet, ArrowUpRight } from "lucide-react";
import { Logo } from "./logo";
import { useLanguage } from "@/lib/i18n";
export function AuthLayout({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { t } = useLanguage();
  const [cardA = "", cardB = ""] = t("authCardTitle").split("\n");
  return (
    <main className="auth-page">
      <div className="ambient" aria-hidden="true" />
      <section className="auth-story">
        <Logo />
        <div className="auth-story-copy">
          <p className="eyebrow">{t("authEyebrow")}</p>
          <h2>
            {t("authStoryA")}
            <br />
            <em>{t("authStoryB")}</em>
          </h2>
          <p>{t("authStoryBody")}</p>
          <div className="auth-art" aria-hidden="true">
            <div className="art-orbit" />
            <div className="art-back-card">
              <Landmark size={27} />
            </div>
            <div className="art-main-card float">
              <span>maylis</span>
              <Wallet size={27} />
              <p>
                {cardA}
                <br />
                {cardB}
              </p>
              <div>
                <span>{t("authCardTag")}</span>
                <ArrowUpRight size={24} />
              </div>
            </div>
            <span className="art-label float float-late">
              <ArrowLeftRight size={17} />
              {t("authArtLabel")}
            </span>
          </div>
        </div>
        <p className="auth-story-foot">{t("authStoryFoot")}</p>
      </section>
      <section className="auth-form-side">
        <div className="mb-10 lg:hidden">
          <Logo />
        </div>
        <div className="auth-form">
          <p className="eyebrow mb-4">{t("authWelcome")}</p>
          <h1>{title}</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{description}</p>
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-7 text-sm text-muted-foreground">{footer}</div>}
          <p className="mt-10 border-t border-border pt-5 text-xs leading-relaxed text-muted-foreground">
            {t("authFootNote")}
            <br />
            {t("authFootNote2")}
          </p>
        </div>
      </section>
    </main>
  );
}
