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

export default function VerifyEmail({
  code,
  url,
}: {
  code: string;
  url: string;
}) {
  return (
    <Html>
      <Head />
      <Preview>Your verification code is {code}</Preview>
      <Tailwind config={emailTailwindConfig()}>
        <Body className="font-sans">
          <Container className="mx-auto px-0 py-5">
            <Section className="mt-0">
              <Heading className="text-primary mx-0 mb-8 p-0 text-[20px] font-medium">
                Your verification code.
              </Heading>
              <Text className="text-secondary text-[16px]">
                Enter the following code to{" "}
                <Link href={url}>verify your email address</Link>.
              </Text>
            </Section>

            <Section className="border-border bg-card mt-4 rounded-2xl border p-4 text-center">
              <Text className="text-primary font-mono text-[24px] font-medium tracking-widest">
                {code}
              </Text>
            </Section>

            <Section className="mt-6">
              <Text className="text-secondary m-0 text-[16px]">
                This code will expire in 10 minutes.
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
