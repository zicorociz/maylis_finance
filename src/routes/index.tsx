import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { ArrowRight, Landmark, ArrowLeftRight, ChartNoAxesCombined } from "lucide-react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
export const Route = createFileRoute("/")({ component: Home });
function Home() {
  const { session, loading } = useAuth();
  // Returning users with a restored session skip the landing page entirely.
  if (!loading && session) return <Navigate to="/app" replace />;
  return (
    <div className="neo-grid min-h-screen bg-[#F7F3EB] text-[#111111]">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-7 sm:px-8">
        <Logo />
        <Button
          variant="outline"
          asChild
          className="rounded-lg border-2 border-black bg-[#8B46CE] font-semibold text-white shadow-[3px_3px_0px_0px_#000000] hover:bg-[#7A3BB8] hover:text-white hover:shadow-[1px_1px_0px_0px_#000000]"
        >
          <Link to="/login">
            Log in
            <ArrowRight size={16} />
          </Link>
        </Button>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-24">
        <p className="eyebrow">MEET YOUR EVERYDAY MONEY COMPANION</p>
        <div className="mt-6 grid gap-10 lg:grid-cols-[1.4fr_1fr]">
          <div>
            <h1 className="display-title font-extrabold tracking-tight text-[#111111]">
              Your money.
              <br />A little more{" "}
              <span className="inline-block -rotate-2 border-2 border-black bg-[#2B70FA] px-6 py-2 text-white shadow-[5px_5px_0px_0px_#000000]">
                clear.
              </span>
            </h1>
            <p className="mt-6 max-w-md text-base font-medium leading-relaxed text-[#222222]">
              Bank accounts, e-wallets and pocket cash. See the whole picture, record the everyday,
              and make space for what matters.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild className="h-12">
                <Link to="/login">
                  Open my money space
                  <ArrowRight size={17} />
                </Link>
              </Button>
              <Button asChild variant="link" className="h-12 px-2">
                <Link to="/register">
                  Create a sign-in
                  <ArrowRight size={16} />
                </Link>
              </Button>
            </div>
            <p className="mt-4 max-w-sm text-xs font-medium leading-relaxed text-[#222222]">
              Create your account and confirm your email with a 6-digit code to get started.
            </p>
          </div>
          <div className="space-y-4 lg:pt-5">
            {[
              [
                Landmark,
                "All your accounts, together.",
                "Track bank balances, e-wallets and cash in one view.",
              ],
              [
                ArrowLeftRight,
                "Every move makes sense.",
                "Separate real spending from transfers between your accounts.",
              ],
              [
                ChartNoAxesCombined,
                "Clarity you can check.",
                "Follow recorded income, expenses, fees and independently reconciled balances.",
              ],
            ].map(([Icon, title, copy], i) => {
              const I = Icon as typeof Landmark;
              return (
                <section key={i} className="card-surface flex gap-4 p-6">
                  <span className="icon-tile bg-primary/10 text-primary">
                    <I size={22} />
                  </span>
                  <div>
                    <h2 className="font-extrabold tracking-tight text-[#111111]">
                      {String(title)}
                    </h2>
                    <p className="mt-2 text-sm font-medium leading-relaxed text-[#222222]">
                      {String(copy)}
                    </p>
                  </div>
                </section>
              );
            })}
          </div>
        </div>
        <footer className="mt-20 flex flex-wrap justify-between gap-3 border-t-2 border-black pt-6 text-xs font-medium text-[#222222]">
          <span>Maylis Finance · A little clarity, every day.</span>
          <span>Manual tracking. No bank connection required.</span>
        </footer>
      </main>
    </div>
  );
}
