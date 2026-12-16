"use client";

import {
  checkEmailSchema,
  signInSchema,
} from "@repo/backend/convex/auth/validation";
import { toDisplayError, tryCatch } from "@repo/shared/utils";
import {
  FieldGroup,
  FieldSeparator,
  Form,
  FormSubmit,
  useAppForm,
} from "@repo/ui/components";
import { Button } from "@repo/ui/components/button";
import { Input } from "@repo/ui/components/input";
import { IconX } from "@tabler/icons-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import type { z } from "zod";

import { useSignIn } from "@/features/auth/hooks";
import { getReturnPath } from "@/features/auth/return-path";

import { AuthCard } from "./auth-card";
import { OAuthButtons } from "./oauth-buttons";

// A Map, because the key comes from the URL and "__proto__" must not match
const SIGN_IN_NOTICES = new Map([
  ["password-set", "Your password is set. Sign in to continue."],
  ["reset", "Your password was reset. Sign in with your new password."],
  // The account may have no password yet, when sign-up stopped after the code
  [
    "verified",
    "Your email is verified. Sign in, or use Forgot password if you have not set a password yet.",
  ],
]);

interface Step {
  email: string;
  name: "email" | "password";
}

// Every email gets the same password step, so the page never shows whether
// an address has an account.
const EmailStep = ({
  email,
  onSuccess,
}: {
  email: string;
  onSuccess: (email: string) => void;
}) => {
  type EmailFormData = z.infer<typeof checkEmailSchema>;

  const form = useAppForm({
    defaultValues: {
      email,
    } satisfies EmailFormData as EmailFormData,
    onSubmit: ({ value }) => onSuccess(value.email),
    validators: {
      onSubmit: checkEmailSchema,
    },
  });

  return (
    <Form form={form}>
      <FieldGroup>
        <form.AppField name="email">
          {(field) => (
            <field.Input
              autoCapitalize="off"
              autoComplete="username"
              autoFocus
              hideLabel
              label="Email"
              placeholder="Your email"
              type="email"
            />
          )}
        </form.AppField>
      </FieldGroup>

      <form.Errors />

      <FormSubmit
        className="w-full"
        isPending={form.state.isSubmitting}
        label="Continue with email"
      />
    </Form>
  );
};

const PasswordStep = ({
  email,
  onReset,
}: {
  email: string;
  onReset: () => void;
}) => {
  const searchParams = useSearchParams();
  const verifyEmailParams = new URLSearchParams({
    email,
    redirect: getReturnPath(searchParams.get("redirect")),
  });
  const { signIn } = useSignIn();

  type PasswordFormData = z.infer<typeof signInSchema>;

  const form = useAppForm({
    defaultValues: {
      email,
      password: "",
    } satisfies PasswordFormData as PasswordFormData,
    validators: {
      onSubmit: signInSchema,
      onSubmitAsync: async ({ value }) => {
        const { error } = await tryCatch(signIn(value));

        if (error) {
          throw toDisplayError(error);
        }
      },
    },
  });

  return (
    <Form form={form}>
      <FieldGroup className="gap-2">
        <div className="relative">
          <Input
            autoComplete="username"
            className="pe-8 disabled:opacity-100"
            disabled
            type="email"
            value={email}
          />
          <Button
            aria-label="Change email"
            className="group absolute inset-e-1 top-1/2 size-6 -translate-y-1/2"
            onClick={onReset}
            size="icon"
            type="button"
            variant="ghost"
          >
            <IconX className="stroke-muted-foreground group-hover:stroke-primary size-3 stroke-3 transition-colors" />
          </Button>
        </div>

        <form.AppField name="password">
          {(field) => (
            <div className="relative flex flex-col items-end justify-baseline gap-1">
              <field.Input
                autoCapitalize="off"
                autoComplete="current-password"
                autoFocus
                hideLabel
                label="Password"
                placeholder="Your password"
                type="password"
              />
              <Link
                className="text-muted-foreground hover:underline hover:underline-offset-2"
                href="/forgot-password"
              >
                Forgot password?
              </Link>
            </div>
          )}
        </form.AppField>
      </FieldGroup>

      <form.Errors />

      <FormSubmit
        className="w-full"
        isPending={form.state.isSubmitting}
        label="Sign in"
      />

      {/* Offered for every email, so it says nothing about the account. A
          right password on an unverified email sends a new code. */}
      <Link
        className="text-muted-foreground block text-center text-xs hover:underline hover:underline-offset-2"
        href={`/verify-email?${verifyEmailParams}`}
      >
        Enter a verification code
      </Link>
    </Form>
  );
};

export const SignInForm = () => {
  const searchParams = useSearchParams();
  const notice = SIGN_IN_NOTICES.get(searchParams.get("notice") ?? "");
  const [step, setStep] = useState<Step>({ email: "", name: "email" });

  return (
    <AuthCard
      footer={
        <p className="text-muted-foreground w-full text-center text-xs">
          Don&apos;t have an account?{" "}
          <Link
            className="text-foreground hover:underline hover:underline-offset-2"
            href="/sign-up"
          >
            Sign up
          </Link>
        </p>
      }
      title="Sign in"
    >
      {notice && (
        <output className="text-muted-foreground block text-center text-xs">
          {notice}
        </output>
      )}

      {step.name === "email" && (
        <EmailStep
          email={step.email}
          onSuccess={(email) => setStep({ email, name: "password" })}
        />
      )}

      {step.name === "password" && (
        <PasswordStep
          email={step.email}
          onReset={() => setStep({ ...step, name: "email" })}
        />
      )}

      <FieldSeparator>or</FieldSeparator>

      <OAuthButtons
        callbackError={
          searchParams.get("error") === "oauth"
            ? "We couldn't complete sign-in. Please try again."
            : undefined
        }
      />
    </AuthCard>
  );
};
