"use client";

import { resetPasswordSchema } from "@repo/backend/convex/auth/validation";
import { toDisplayError, tryCatch } from "@repo/shared/utils";
import { FieldGroup, Form, FormSubmit, useAppForm } from "@repo/ui/components";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { z } from "zod";

import { useResetPassword } from "@/features/auth/hooks";

import { AuthCard } from "./auth-card";
import { PASSWORD_HINT } from "./set-password-form";

type FormData = z.infer<typeof resetPasswordSchema>;

export const ResetPasswordForm = () => {
  const token = useSearchParams().get("token");

  const { resetPassword } = useResetPassword();

  const form = useAppForm({
    defaultValues: {
      password: "",
      token: token ?? "",
    } satisfies FormData as FormData,
    validators: {
      onSubmit: resetPasswordSchema,
      onSubmitAsync: async ({ value }) => {
        const { cause, error } = await tryCatch(() => resetPassword(value));

        if (error) {
          throw toDisplayError(cause);
        }
      },
    },
  });

  if (!token) {
    return (
      <AuthCard title="Invalid reset link">
        <p className="text-muted-foreground text-xs">
          This password reset link is invalid or has expired. Please{" "}
          <Link
            className="text-foreground hover:text-primary underline underline-offset-4"
            href="/forgot-password"
          >
            request a new one
          </Link>
          .
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      description={PASSWORD_HINT}
      footer={
        // A dead link's error sends the person to Forgot password, so it is
        // always one step away
        <p className="text-muted-foreground w-full text-center text-xs">
          Need a new link?{" "}
          <Link
            className="text-foreground hover:text-primary underline underline-offset-4"
            href="/forgot-password"
          >
            Forgot password
          </Link>
        </p>
      }
      title="Set new password"
    >
      <Form form={form}>
        <FieldGroup>
          <form.AppField name="password">
            {(field) => (
              <field.Input
                autoCapitalize="off"
                autoComplete="new-password"
                autoFocus
                label="New Password"
                placeholder="••••••••"
                type="password"
              />
            )}
          </form.AppField>

          <form.Errors />

          <FormSubmit
            hasChanged={(values) => values.password !== ""}
            isPending={form.state.isSubmitting}
            label="Reset password"
          />
        </FieldGroup>
      </Form>
    </AuthCard>
  );
};
