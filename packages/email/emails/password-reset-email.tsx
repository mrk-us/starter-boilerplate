import {
  Body,
  Container,
  Head,
  Heading,
  Html,
  Link,
  Preview,
  Section,
  Tailwind,
  Text,
} from "@react-email/components";
import { APP_NAME } from "@repo/config";

export default function PasswordResetEmail({ url }: { url: string }) {
  return (
    <Html>
      <Head />
      <Preview>Reset your password</Preview>
      <Tailwind
        config={{
          darkMode: "class",
          theme: {
            extend: {
              colors: {
                border: "#e9e9e9",
                brand: "#0099ff",
                card: "#f4f4f4",
                primary: "#000000",
                secondary: "#333333",
              },
              fontFamily: {
                sans: ["Inter Variable", "Inter", "system-ui", "sans-serif"],
              },
            },
          },
        }}
      >
        <Body className="font-sans">
          <Container className="mx-auto px-0 py-5">
            <Section className="mt-0">
              <Heading className="text-primary mx-0 mb-8 p-0 text-[20px] font-medium">
                Reset your password
              </Heading>
              <Text className="text-secondary text-[16px]">
                We received a request to reset your password. Click the link
                below to choose a new password.
              </Text>
            </Section>

            <Section className="mt-4">
              <Link
                className="bg-primary inline-block rounded-lg px-6 py-3 text-[16px] font-medium text-white no-underline"
                href={url}
              >
                Reset Password
              </Link>
            </Section>

            <Section className="mt-6">
              <Text className="text-secondary m-0 text-[16px]">
                This link will expire in 24 hours.
              </Text>
              <Text className="text-secondary/70 mt-4 text-[14px]">
                If you didn&apos;t request a password reset, you can safely
                ignore this email. Your password will not be changed.
              </Text>
            </Section>

            <Section className="mt-4">
              <Text className="text-secondary m-0 text-[16px]">Thanks,</Text>
              <Text className="text-secondary m-0 text-[16px]">{APP_NAME}</Text>
            </Section>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
}
