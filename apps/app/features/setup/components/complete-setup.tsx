"use client";

import { updateUserNameSchema } from "@repo/backend/convex/users/validation";
import { toDisplayError, tryCatch } from "@repo/shared/utils";
import { Form, FormSubmit, useAppForm } from "@repo/ui/components";

import { useCompleteSetup } from "@/features/setup/hooks";
import { useCurrentUser } from "@/features/user/hooks";

export const CompleteSetup = () => {
  const { user } = useCurrentUser();
  const { completeSetup } = useCompleteSetup();

  const form = useAppForm({
    defaultValues: {
      name: user?.name ?? "",
    },
    validators: {
      onSubmit: updateUserNameSchema,
      onSubmitAsync: async ({ value }) => {
        const { error } = await tryCatch(async () => {
          await completeSetup(value.name);
        });

        if (error) {
          throw toDisplayError(error);
        }
      },
    },
  });

  return (
    <Form form={form}>
      <form.AppField name="name">
        {(field) => <field.Input autoFocus label="What should we call you?" />}
      </form.AppField>

      <form.Errors />

      <FormSubmit
        hasChanged={(values) => values.name !== ""}
        isPending={form.state.isSubmitting}
        label="Continue"
      />
    </Form>
  );
};
