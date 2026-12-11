"use client";

import { forgotPasswordSchema } from "@repo/backend/convex/auth/validation";
import { toDisplayError, tryCatch } from "@repo/shared/utils";
import { FieldGroup, Form, FormSubmit, useAppForm } from "@repo/ui/components";
import Link from "next/link";
import type { z } from "zod";

import { useForgotPassword } from "@/features/auth/hooks";

import { AuthCard } from "./auth-card";

type FormData = z.infer<typeof forgotPasswordSchema>;

export const ForgotPasswordForm = () => {
  const { forgotPassword, isSuccess } = useForgotPassword();

  const form = useAppForm({
    defaultValues: {
      email: "",
    } satisfies FormData as FormData,
    validators: {
      onSubmit: forgotPasswordSchema,
      onSubmitAsync: async ({ value }) => {
        const { cause, error } = await tryCatch(() => forgotPassword(value));

        if (error) {
          throw toDisplayError(cause);
        }
      },
    },
  });

  return (
    <AuthCard
      description="Enter your email address and we'll send you a link to reset your password"
      footer={
        <p className="text-muted-foreground w-full text-center text-xs">
          Remember your password?{" "}
          <Link
            className="text-foreground hover:text-primary underline underline-offset-4"
            href="/sign-in"
          >
            Sign in
          </Link>
        </p>
      }
      title="Reset password"
    >
      <Form form={form}>
        <FieldGroup>
          {isSuccess && (
            <div className="bg-positive/7.5 text-positive relative flex flex-row gap-3 rounded-lg py-2 pr-3 pl-2 text-xs font-medium">
              <div className="bg-positive w-1 shrink-0 self-stretch rounded-full" />
              Check your email for a password reset link.
            </div>
          )}

          <form.AppField name="email">
            {(field) => (
              <field.Input
                autoCapitalize="off"
                autoComplete="email"
                autoFocus
                label="Email"
                placeholder="you@example.com"
                type="email"
              />
            )}
          </form.AppField>

          <form.Errors />

          <FormSubmit
            hasChanged={(values) => values.email !== ""}
            isPending={form.state.isSubmitting}
            label="Send reset link"
          />
        </FieldGroup>
      </Form>
    </AuthCard>
  );
};
