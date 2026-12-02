import { APP_NAME } from "@repo/config";
import { createFileRoute } from "@tanstack/react-router";

import { ConvexStatus } from "@/features/shared/components/convex-status";

const Home = () => <ConvexStatus />;

export const Route = createFileRoute("/")({
  component: Home,
  head: () => ({ meta: [{ title: APP_NAME }] }),
});
