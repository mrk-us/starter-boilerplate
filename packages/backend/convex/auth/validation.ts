import { z } from "zod";

import { PASSWORD_POLICY } from "./constants";

export const authSchema = z.object({
  authId: z.string("authId is required"),
  email: z.email("Invalid email address").min(1, "Email is required"),
  verificationCode: z.string().length(6, "Code must be 6 digits"),
});

const encoder = new TextEncoder();

export const createPasswordSchema = z.object({
  password: z
    .string()
    .min(
      PASSWORD_POLICY.minLength,
      `Password must be at least ${PASSWORD_POLICY.minLength} characters`
    )
    .refine(
      (password) =>
        encoder.encode(password).byteLength <= PASSWORD_POLICY.maxBytes,
      "Password is too long"
    ),
});

export const usePasswordSchema = z.object({
  password: z.string().min(1, "Password is required"),
});

export const signUpSchema = z.object({
  email: authSchema.shape.email,
  // The token of the emailed link, when the code page that link opened asks
  // for a new code
  linkToken: z.string().optional(),
});

export const verifyEmailSchema = z.object({
  code: authSchema.shape.verificationCode,
  email: authSchema.shape.email,
  // The token of the emailed link, when the person opened it
  linkToken: z.string().optional(),
});

export const setPasswordSchema = z.object({
  password: createPasswordSchema.shape.password,
  token: z.string().min(1, "Token is required"),
});

export const signInSchema = z.object({
  email: authSchema.shape.email,
  password: usePasswordSchema.shape.password,
});

export const checkEmailSchema = z.object({
  email: authSchema.shape.email,
});

export const forgotPasswordSchema = z.object({
  email: authSchema.shape.email,
});

export const resetPasswordSchema = z.object({
  password: createPasswordSchema.shape.password,
  token: z.string().min(1, "Token is required"),
});
