import type { ReactNode } from "react";
import { ArrowLeftRight, Landmark, Wallet, ArrowUpRight } from "lucide-react";
import { Logo } from "./logo";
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
  return (
    <main className="auth-page">
      <section className="auth-story">
        <Logo />
        <div className="auth-story-copy">
          <p className="eyebrow">YOUR MONEY. A LITTLE MORE CLEAR.</p>
          <h2>
            More clarity.
            <br />
            More <em>breathing room.</em>
          </h2>
          <p>Bring your accounts, everyday spending and little wins into one calm space.</p>
          <div className="auth-art" aria-hidden="true">
            <div className="art-orbit" />
            <div className="art-back-card">
              <Landmark size={27} />
            </div>
            <div className="art-main-card">
              <span>maylis</span>
              <Wallet size={27} />
              <p>
                Money,
                <br />
                with intention.
              </p>
              <div>
                <span>YOUR EVERYDAY COMPANION</span>
                <ArrowUpRight size={24} />
              </div>
            </div>
            <span className="art-label">
              <ArrowLeftRight size={17} />
              All your accounts. One picture.
            </span>
          </div>
        </div>
        <p className="auth-story-foot">
          A little attention today. A little more confidence tomorrow.
        </p>
      </section>
      <section className="auth-form-side">
        <div className="mb-10 lg:hidden">
          <Logo />
        </div>
        <div className="auth-form">
          <p className="eyebrow mb-4">WELCOME TO YOUR MONEY SPACE</p>
          <h1>{title}</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{description}</p>
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-7 text-sm text-muted-foreground">{footer}</div>}
          <p className="mt-10 border-t border-border pt-5 text-xs leading-relaxed text-muted-foreground">
            Manual tracking. No bank credentials required.
            <br />
            Your account is activated once your email is confirmed.
          </p>
        </div>
      </section>
    </main>
  );
}
