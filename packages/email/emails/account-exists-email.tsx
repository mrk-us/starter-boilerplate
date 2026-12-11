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

import { emailTailwindConfig } from "../tailwind-config";

export default function AccountExistsEmail({
  resetUrl,
  signInUrl,
}: {
  resetUrl: string;
  signInUrl: string;
}) {
  return (
    <Html>
      <Head />
      <Preview>You already have an account</Preview>
      <Tailwind config={emailTailwindConfig()}>
        <Body className="font-sans">
          <Container className="mx-auto px-0 py-5">
            <Section className="mt-0">
              <Heading className="text-primary mx-0 mb-8 p-0 text-[20px] font-medium">
                You already have an account
              </Heading>
              <Text className="text-secondary text-[16px]">
                Someone tried to create a {APP_NAME} account with this email
                address. You already have one, so no new account was created.
              </Text>
            </Section>

            <Section className="mt-4">
              <Link
                className="bg-primary inline-block rounded-lg px-6 py-3 text-[16px] font-medium text-white no-underline"
                href={signInUrl}
              >
                Sign in
              </Link>
            </Section>

            <Section className="mt-6">
              <Text className="text-secondary m-0 text-[16px]">
                Forgot your password or never set one?{" "}
                <Link href={resetUrl}>Reset your password</Link>.
              </Text>
              <Text className="text-secondary/70 mt-4 text-[14px]">
                If you didn&apos;t try to sign up, you can safely ignore this
                email.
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
