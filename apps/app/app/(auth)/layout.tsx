import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="size-screen bg-surface flex h-svh flex-row items-center p-5 *:w-full *:flex-1">
      <div className="">{children}</div>

      <div className="corner-superellipse/1.2 bg-page hidden self-stretch rounded-3xl lg:block" />
    </div>
  );
}
