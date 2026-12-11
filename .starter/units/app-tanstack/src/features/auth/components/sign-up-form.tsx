import { signUpSchema } from "@repo/backend/convex/auth/validation";
import { toDisplayError, tryCatch } from "@repo/shared/utils";
import {
  FieldGroup,
  FieldSeparator,
  Form,
  FormSubmit,
  useAppForm,
} from "@repo/ui/components";
import { Link, useNavigate } from "@tanstack/react-router";
import type { z } from "zod";

import { useSignUp } from "@/features/auth/hooks";

import { AuthCard } from "./auth-card";
import { OAuthButtons } from "./oauth-buttons";

type FormData = z.infer<typeof signUpSchema>;

const signInFooter = (
  <p className="text-muted-foreground w-full text-center text-xs">
    Already have an account?{" "}
    <Link
      className="text-foreground hover:underline hover:underline-offset-2"
      to="/sign-in"
    >
      Sign in
    </Link>
  </p>
);

// Sign-up asks for the email only. The password comes after the emailed code,
// so no account has a password before its email is verified.
export const SignUpForm = () => {
  const navigate = useNavigate();
  const { signUp } = useSignUp();

  const form = useAppForm({
    defaultValues: {
      email: "",
    } satisfies FormData as FormData,
    validators: {
      onSubmit: signUpSchema,
      onSubmitAsync: async ({ value }) => {
        const { cause, error } = await tryCatch(() => signUp(value.email));

        if (error) {
          throw toDisplayError(cause);
        }

        await navigate({
          search: { email: value.email },
          to: "/verify-email",
        });
      },
    },
  });

  return (
    <AuthCard footer={signInFooter} title="Create account">
      <Form form={form}>
        <FieldGroup className="gap-2">
          <form.AppField name="email">
            {(field) => (
              <field.Input
                autoCapitalize="off"
                autoComplete="email"
                autoFocus
                hideLabel
                label="Email"
                placeholder="Enter your email"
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

      <FieldSeparator>or</FieldSeparator>

      <OAuthButtons />
    </AuthCard>
  );
};
