import { AuthKit } from "@convex-dev/workos-authkit";
import type { AuthFunctions } from "@convex-dev/workos-authkit";

import { components, internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";

const authFunctions: AuthFunctions = {
  authKitAction: internal.auth.actions.authKitAction,
  authKitEvent: internal.auth.events.authKitEvent,
};

export const authKit = new AuthKit<DataModel>(components.workOSAuthKit, {
  authFunctions,
});
