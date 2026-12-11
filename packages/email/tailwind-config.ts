import type { Tailwind } from "@react-email/components";
import type { ComponentProps } from "react";

export const emailTailwindConfig = (colors: Record<string, string> = {}) =>
  ({
    darkMode: "class",
    theme: {
      extend: {
        colors: {
          border: "#e9e9e9",
          brand: "#0099ff",
          card: "#f4f4f4",
          primary: "#000000",
          secondary: "#333333",
          ...colors,
        },
        fontFamily: {
          sans: ["Inter Variable", "Inter", "system-ui", "sans-serif"],
        },
      },
    },
  }) satisfies ComponentProps<typeof Tailwind>["config"];
