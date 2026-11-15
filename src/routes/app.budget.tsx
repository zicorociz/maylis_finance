import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/app-shell";
import { EmptyStateCard } from "@/components/query-state";
import { Button } from "@/components/ui/button";
export const Route = createFileRoute("/app/budget")({
  component: () => (
    <>
      <PageHeader title="Budget planning" />
      <EmptyStateCard
        title="Not included in this release"
        description="Maylis currently focuses on reliable account balances and recorded activity. Budget and survival-mode calculations have not been implemented."
        action={
          <Button asChild>
            <Link to="/app">Back to overview</Link>
          </Button>
        }
      />
    </>
  ),
});
