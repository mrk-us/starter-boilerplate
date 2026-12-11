"use client";

import { useState } from "react";
import type { ReactElement, ReactNode } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog";
import { FormErrorContent } from "./form/form-errors";

interface ConfirmDialogProps {
  cancelLabel: string;
  confirmLabel: string;
  description: ReactNode;
  /** Rejects with an Error whose message is written for a person. */
  onConfirm: () => Promise<void>;
  title: string;
  trigger: ReactElement;
}

type ConfirmDialogState =
  | { state: "closed" }
  | { state: "confirming" }
  | { state: "submitting" }
  | { error: unknown; state: "failed" };

/** Asks before a destructive action, and stays open until it succeeds. */
const ConfirmDialog = ({
  cancelLabel,
  confirmLabel,
  description,
  onConfirm,
  title,
  trigger,
}: ConfirmDialogProps) => {
  const [dialog, setDialog] = useState<ConfirmDialogState>({ state: "closed" });
  const isSubmitting = dialog.state === "submitting";

  const handleOpenChange = (open: boolean) => {
    if (!isSubmitting) {
      setDialog({ state: open ? "confirming" : "closed" });
    }
  };

  const handleConfirm = async () => {
    setDialog({ state: "submitting" });
    try {
      await onConfirm();
      setDialog({ state: "closed" });
    } catch (error) {
      setDialog({ error, state: "failed" });
    }
  };

  return (
    <AlertDialog
      onOpenChange={handleOpenChange}
      open={dialog.state !== "closed"}
    >
      <AlertDialogTrigger render={trigger} />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {dialog.state === "failed" && (
          <FormErrorContent errors={dialog.error} />
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isSubmitting}>
            {cancelLabel}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            pending={isSubmitting}
            variant="destructive"
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export { ConfirmDialog };
