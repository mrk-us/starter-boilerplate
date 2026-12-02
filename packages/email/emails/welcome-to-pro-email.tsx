import {
  Body,
  Container,
  Head,
  Heading,
  Html,
  Preview,
  Section,
  Tailwind,
  Text,
} from "@react-email/components";

interface WelcomeToProEmailProps {
  name: string;
}

export default function WelcomeToProEmail({ name }: WelcomeToProEmailProps) {
  return (
    <Html>
      <Head />
      <Preview>
        Welcome to Pro! You now have access to all premium features
      </Preview>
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
                success: "#22c55e",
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
                🎉 Welcome to Pro!
              </Heading>
              <Text className="text-secondary text-[16px]">Hi {name},</Text>
              <Text className="text-secondary text-[16px]">
                Thank you for upgrading to Pro! You now have access to all
                features.
              </Text>
            </Section>

            <Section className="border-border bg-card mt-4 rounded-2xl border p-4">
              <Text className="text-primary m-0 text-[16px] font-medium">
                What&apos;s included in Pro:
              </Text>
              <Text className="text-secondary m-0 mt-2 text-[14px]">
                ✓ Unlimited access to all features
              </Text>
              <Text className="text-secondary m-0 mt-1 text-[14px]">
                ✓ Priority support
              </Text>
              <Text className="text-secondary m-0 mt-1 text-[14px]">
                ✓ Advanced analytics
              </Text>
              <Text className="text-secondary m-0 mt-1 text-[14px]">
                ✓ Early access to new features
              </Text>
            </Section>

            <Section className="mt-8">
              <Text className="text-secondary m-0 text-[16px]">
                If you have any questions, don&apos;t hesitate to reach out to
                our support team.
              </Text>
              <Text className="text-secondary m-0 mt-4 text-[16px]">
                Best regards,
              </Text>
              <Text className="text-secondary m-0 text-[16px]">The Team</Text>
            </Section>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
}
