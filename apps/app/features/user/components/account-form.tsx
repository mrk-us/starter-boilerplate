"use client";

import { updateUserNameSchema } from "@repo/backend/convex/users/validation";
import { toDisplayError, tryCatch } from "@repo/shared/utils";
import {
  Button,
  ConfirmDialog,
  Form,
  FormSubmit,
  useAppForm,
} from "@repo/ui/components";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@repo/ui/components/avatar";
import { FormErrorContent } from "@repo/ui/components/form/form-errors";
import { IconUser } from "@tabler/icons-react";
import type { z } from "zod";

import {
  useCurrentUser,
  useDeleteAccount,
  useUpdateName,
} from "@/features/user/hooks";

type FormData = z.infer<typeof updateUserNameSchema>;

export const AccountForm = () => {
  const { user } = useCurrentUser();

  const { updateName, isPending: isUpdatingName, savedName } = useUpdateName();

  const {
    deleteAccount,
    finishSignOut,
    isDeleted,
    isSigningOut,
    signOutError,
  } = useDeleteAccount();

  // Get initials from name for fallback
  const initials = user?.name
    ?.split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  const form = useAppForm({
    defaultValues: {
      name: user?.name ?? "",
    } satisfies FormData as FormData,
    validators: {
      onSubmit: updateUserNameSchema,
      onSubmitAsync: async ({ value }) => {
        const { error } = await tryCatch(updateName(value.name));

        if (error) {
          throw toDisplayError(error);
        }
      },
    },
  });

  if (isDeleted) {
    return (
      <main className="mx-auto flex max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
        <h1>Your account was deleted</h1>
        <p className="text-muted-foreground text-sm">Sign out to finish.</p>
        <FormErrorContent errors={signOutError} />
        <Button onClick={finishSignOut} pending={isSigningOut} type="button">
          Sign out
        </Button>
      </main>
    );
  }

  return (
    <main className="mx-auto flex max-w-md flex-col items-center justify-center gap-10 p-6">
      <h1>Account</h1>

      <Avatar className="size-20">
        {user?.profilePictureUrl ? (
          <AvatarImage
            alt={user.name ?? "Avatar"}
            src={user.profilePictureUrl}
          />
        ) : null}
        <AvatarFallback className="text-xl">
          {initials || <IconUser className="size-8" />}
        </AvatarFallback>
      </Avatar>

      <Form form={form}>
        <form.AppField name="name">
          {(field) => <field.Input label="Name" />}
        </form.AppField>

        <form.Errors />

        <FormSubmit
          hasChanged={(values) => values.name !== user?.name}
          isPending={isUpdatingName}
          label="Save"
        />

        <form.Subscribe selector={(state) => state.values.name}>
          {(name) =>
            name === savedName ? (
              <output className="block text-sm">Name saved.</output>
            ) : null
          }
        </form.Subscribe>
      </Form>

      <ConfirmDialog
        cancelLabel="Keep Account"
        confirmLabel="Yes, Delete"
        description="This permanently deletes your account and cancels any subscription. You can't undo this."
        onConfirm={deleteAccount}
        title="Delete your account?"
        trigger={<Button>Delete Account</Button>}
      />
    </main>
  );
};
