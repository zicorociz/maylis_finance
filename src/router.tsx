import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: 1, staleTime: 15_000 } },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // A new page starts at the top at once; scrolling there would fight its entrance.
    scrollRestorationBehavior: "instant",
    // Fetch a page's code when a link is hovered or touched, so it opens without a wait.
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
  });

  return router;
};
