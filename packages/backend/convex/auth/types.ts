import type { User } from "@workos-inc/node";

export type WorkOSUser = Pick<
  User,
  | "createdAt"
  | "email"
  | "emailVerified"
  | "externalId"
  | "firstName"
  | "id"
  | "lastName"
  | "lastSignInAt"
  | "locale"
  | "metadata"
  | "name"
  | "object"
  | "profilePictureUrl"
  | "updatedAt"
>;

export interface AuthenticateResult {
  accessToken: string;
  refreshToken: string;
  user: WorkOSUser;
}
