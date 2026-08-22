import { Outlet, createFileRoute } from "@tanstack/react-router";

/** Layout route for the interview preparation section. */
export const Route = createFileRoute("/interview")({
  component: () => <Outlet />,
});
