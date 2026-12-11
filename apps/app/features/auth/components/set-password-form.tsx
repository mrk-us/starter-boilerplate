"use client";

import { PASSWORD_POLICY } from "@repo/backend/convex/auth/constants";
import { setPasswordSchema } from "@repo/backend/convex/auth/validation";
import { toDisplayError, tryCatch } from "@repo/shared/utils";
import { FieldGroup, Form, FormSubmit, useAppForm } from "@repo/ui/components";
import type { z } from "zod";

import { useSetPassword } from "@/features/auth/hooks";

import { AuthCard } from "./auth-card";

type FormData = z.infer<typeof setPasswordSchema>;

export const PASSWORD_HINT = `Use at least ${PASSWORD_POLICY.minLength} characters.`;

export const SetPasswordForm = ({
  destination,
  email,
  token,
}: {
  destination: string;
  email: string;
  token: string;
}) => {
  const { setPassword } = useSetPassword(destination);

  const form = useAppForm({
    defaultValues: {
      password: "",
      token,
    } satisfies FormData as FormData,
    validators: {
      onSubmit: setPasswordSchema,
      onSubmitAsync: async ({ value }) => {
        const { cause, error } = await tryCatch(() => setPassword(value));

        if (error) {
          throw toDisplayError(cause);
        }
      },
    },
  });

  return (
    <AuthCard description={PASSWORD_HINT} title="Choose a password">
      <Form form={form}>
        <FieldGroup>
          {/* Lets a password manager save the password for this email */}
          <input
            autoComplete="username"
            hidden
            readOnly
            type="email"
            value={email}
          />

          <form.AppField name="password">
            {(field) => (
              <field.Input
                autoCapitalize="off"
                autoComplete="new-password"
                autoFocus
                label="Password"
                type="password"
              />
            )}
          </form.AppField>

          <form.Errors />

          <FormSubmit
            hasChanged={(values) => values.password !== ""}
            isPending={form.state.isSubmitting}
            label="Set password"
          />
        </FieldGroup>
      </Form>
    </AuthCard>
  );
};
