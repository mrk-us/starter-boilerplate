import { AuthKit } from "@convex-dev/workos-authkit";
import type { AuthFunctions } from "@convex-dev/workos-authkit";

import { components, internal } from "../_generated/api";
import type { DataModel } from "../_generated/dataModel";

const authFunctions: AuthFunctions = {
  authKitAction: internal.auth.actions.authKitAction,
  authKitEvent: internal.auth.events.authKitEvent,
};

/**
 * Needs WORKOS_API_KEY, WORKOS_CLIENT_ID, WORKOS_WEBHOOK_SECRET and
 * WORKOS_ACTION_SECRET, the Action signing secret or a setup placeholder.
 */

/**
 * Initialize AuthKit component
 */
export const authKit = new AuthKit<DataModel>(components.workOSAuthKit, {
  authFunctions,
});
