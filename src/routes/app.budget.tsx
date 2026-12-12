import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/app-shell";
import { EmptyStateCard } from "@/components/query-state";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";
export const Route = createFileRoute("/app/budget")({ component: Budget });
function Budget() {
  const { t } = useLanguage();
  return (
    <>
      <PageHeader title={t("budgetTitle")} />
      <EmptyStateCard
        title={t("budgetEmptyTitle")}
        description={t("budgetEmptyBody")}
        action={
          <Button asChild>
            <Link to="/app">{t("budgetBack")}</Link>
          </Button>
        }
      />
    </>
  );
}
