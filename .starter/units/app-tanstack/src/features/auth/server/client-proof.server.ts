import { createClientProof } from "@repo/backend/convex/auth/proofs";
import { getRequestHeader, getRequestIP } from "@tanstack/react-start/server";

export const getClientProof = () =>
  createClientProof(getRequestHeader("x-forwarded-for") ?? getRequestIP());
