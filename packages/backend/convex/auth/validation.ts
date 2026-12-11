import { z } from "zod";

import { PASSWORD_POLICY } from "./constants";

/**
 * Base auth schemas
 */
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

/**
 * Sign-up asks for the email only; the password comes after the code
 */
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

/**
 * The first password, with the token the right code returned
 */
export const setPasswordSchema = z.object({
  password: createPasswordSchema.shape.password,
  token: z.string().min(1, "Token is required"),
});

/**
 * Sign in with email and password
 */
export const signInSchema = z.object({
  email: authSchema.shape.email,
  password: usePasswordSchema.shape.password,
});

/**
 * Email step of sign-in
 */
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
