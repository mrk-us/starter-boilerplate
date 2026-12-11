import type { FormHTMLAttributes, ReactNode } from "react";

interface FormWithAppForm {
  AppForm: React.ComponentType<{ children?: ReactNode }>;
  handleSubmit: () => void;
}

export type FormProps = {
  children: ReactNode;
  form: FormWithAppForm;
  onSubmit?: (e: React.FormEvent<HTMLFormElement>) => void;
} & Omit<FormHTMLAttributes<HTMLFormElement>, "onSubmit">;

export const Form = ({ children, form, onSubmit, ...formProps }: FormProps) => (
  // Before hydration, or when scripts fail, the browser submits the form
  // itself. POST keeps field values such as passwords out of the URL.
  <form
    method="post"
    onSubmit={(e) => {
      e.preventDefault();
      e.stopPropagation();
      if (onSubmit) {
        onSubmit(e);
      } else {
        form.handleSubmit();
      }
    }}
    {...formProps}
    className="w-full space-y-4"
    noValidate
  >
    <form.AppForm>{children}</form.AppForm>
  </form>
);
