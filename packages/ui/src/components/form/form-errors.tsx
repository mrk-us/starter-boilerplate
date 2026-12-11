import { cn } from "@repo/ui/lib/utils";
import { useMemo } from "react";

import { useFormContext } from "./context";

interface FormErrorsProps {
  className?: string;
}

export const FormErrors = ({ className }: FormErrorsProps) => {
  const { Subscribe } = useFormContext();

  return (
    <Subscribe selector={(state) => state.errorMap}>
      {(errorMap) => {
        const { onSubmit: onSubmitError } = errorMap;

        return (
          <FormErrorContent className={className} errors={onSubmitError} />
        );
      }}
    </Subscribe>
  );
};

export const FormErrorContent = ({
  errors,
  className,
}: {
  errors: unknown;
  className?: string;
}) => {
  const content = useMemo(() => {
    if (!errors) {
      return null;
    }

    if (typeof errors === "string") {
      return errors;
    }

    // An Error thrown by an async validator becomes the form's submit error.
    // Its message is shown as it is, so a validator throws only an Error
    // whose message is written for a person.
    if (errors instanceof Error) {
      return errors.message;
    }

    if (Array.isArray(errors)) {
      const messages = errors.filter(
        (e): e is string => typeof e === "string" && e.length > 0
      );

      if (messages.length === 0) {
        return null;
      }
      if (messages.length === 1) {
        return messages[0];
      }

      return (
        <ul className="ml-3 flex list-disc flex-col">
          {messages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      );
    }

    return null;
  }, [errors]);

  if (!content) {
    return null;
  }

  return (
    <div
      className={cn(
        "bg-destructive/7.5 text-destructive relative flex flex-row gap-3 rounded-lg py-2 pr-3 pl-2 text-xs font-medium",
        className
      )}
      role="alert"
    >
      <div className="bg-destructive w-1 shrink-0 self-stretch rounded-full" />
      {content}
    </div>
  );
};
