"use client";

import { verifyEmailSchema } from "@repo/backend/convex/auth/validation";
import { getErrorMessage, toDisplayError, tryCatch } from "@repo/shared/utils";
import { FieldGroup, Form, FormSubmit, useAppForm } from "@repo/ui/components";
import { FormErrorContent } from "@repo/ui/components/form/form-errors";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { z } from "zod";

import { useSignUp, useVerifyEmail } from "@/features/auth/hooks";
import { getReturnPath } from "@/features/auth/return-path";

import { AuthCard } from "./auth-card";
import { SetPasswordForm } from "./set-password-form";

type FormData = z.infer<typeof verifyEmailSchema>;

type Step =
  | { step: "code" }
  | { email: string; step: "password"; token: string };

type ResendStatus =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent"; email: string }
  | { kind: "failed"; message: string };

const CodeStep = ({
  email,
  linkToken,
  onPasswordStep,
  redirect,
}: {
  email: string;
  linkToken: string | undefined;
  onPasswordStep: (step: { email: string; token: string }) => void;
  redirect: string;
}) => {
  const router = useRouter();
  const { verifyEmail } = useVerifyEmail();
  // Sign-up again is how a new code is sent, so it answers alike for every
  // email. The link's token keeps others who spend sign-up from blocking it.
  const { signUp } = useSignUp();
  const [resendStatus, setResendStatus] = useState<ResendStatus>({
    kind: "idle",
  });

  const form = useAppForm({
    defaultValues: {
      code: "",
      email,
    } satisfies FormData as FormData,
    validators: {
      onSubmit: verifyEmailSchema,
      onSubmitAsync: async ({ value }) => {
        const { cause, data, error } = await tryCatch(() =>
          verifyEmail({ ...value, linkToken })
        );

        if (error) {
          throw toDisplayError(cause);
        }

        if (data.next === "setPassword") {
          onPasswordStep({ email: value.email, token: data.token });
          return;
        }

        router.push(
          `/sign-in?${new URLSearchParams({ notice: "verified", redirect })}`
        );
      },
    },
  });

  const handleResend = async () => {
    const typedEmail = form.getFieldValue("email").trim();

    if (!typedEmail) {
      setResendStatus({ kind: "failed", message: "Enter your email first." });
      return;
    }

    setResendStatus({ kind: "sending" });
    const { error } = await tryCatch(signUp(typedEmail, linkToken));
    setResendStatus(
      error
        ? { kind: "failed", message: getErrorMessage(error) }
        : { email: typedEmail, kind: "sent" }
    );
  };

  return (
    <AuthCard
      description="Enter the 6-digit code we emailed you."
      title="Verify your email"
    >
      <Form form={form}>
        <FieldGroup>
          <form.AppField name="email">
            {(field) => (
              <field.Input
                autoCapitalize="off"
                autoComplete="email"
                autoFocus={!email}
                label="Email"
                type="email"
              />
            )}
          </form.AppField>

          <form.AppField name="code">
            {(field) => (
              <field.Input
                autoComplete="one-time-code"
                autoFocus={Boolean(email)}
                inputMode="numeric"
                label="Code"
                maxLength={6}
              />
            )}
          </form.AppField>

          <form.Errors />

          <FormSubmit
            hasChanged={(values) => values.code !== ""}
            isPending={form.state.isSubmitting}
            label="Verify email"
          />
        </FieldGroup>
      </Form>

      <button
        disabled={resendStatus.kind === "sending"}
        onClick={handleResend}
        type="button"
      >
        Send a new code
      </button>

      {/* The same words for every email: a limit may have dropped the email,
          and a verified account gets the account-exists email instead */}
      {resendStatus.kind === "sent" && (
        <output className="text-muted-foreground block text-center text-xs">
          If a code can be sent, we sent one to {resendStatus.email}. Check your
          latest email.
        </output>
      )}

      <FormErrorContent
        errors={
          resendStatus.kind === "failed" ? resendStatus.message : undefined
        }
      />
    </AuthCard>
  );
};

export const VerifyEmailForm = () => {
  // The link token may sit in the URL: it only gives this email's code
  // attempts their own rate limit, and verifies nothing by itself
  const searchParams = useSearchParams();
  const email = searchParams.get("email") ?? "";
  const redirect = getReturnPath(searchParams.get("redirect"));
  const linkToken = searchParams.get("token") ?? undefined;
  const [current, setCurrent] = useState<Step>({ step: "code" });

  if (current.step === "password") {
    return (
      <SetPasswordForm
        destination={redirect}
        email={current.email}
        token={current.token}
      />
    );
  }

  return (
    <CodeStep
      email={email}
      linkToken={linkToken}
      onPasswordStep={(step) => setCurrent({ ...step, step: "password" })}
      redirect={redirect}
    />
  );
};
