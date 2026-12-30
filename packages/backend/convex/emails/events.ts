"use node";

import { Buffer } from "node:buffer";

import { tryCatchRaw } from "@repo/shared";
import { z } from "zod";

import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import { requireEnv } from "../env";
import { log } from "../log";
import { ExternalServiceError, reasonForStatus } from "../services";

const envelope = z.object({
  errors: z.array(z.object({ code: z.number() })).optional(),
  result: z.unknown(),
  success: z.boolean(),
});

interface CloudflareRequest<T> {
  body: object;
  path: string;
  result: z.ZodType<T>;
  token: string;
}

const postCloudflare = async <T>({
  body,
  path,
  result,
  token,
}: CloudflareRequest<T>): Promise<T> => {
  const account = encodeURIComponent(requireEnv("CLOUDFLARE_ACCOUNT_ID"));
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/${path}`,
    {
      body: JSON.stringify(body),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    }
  );
  const json = await tryCatchRaw(() => response.json());
  const parsed = envelope.safeParse(json.data);
  if (!(response.ok && parsed.success && parsed.data.success)) {
    const code = parsed.data?.errors?.[0]?.code;
    const retryAfter = response.headers.get("Retry-After");
    throw new ExternalServiceError(
      `Cloudflare ${path} failed (HTTP ${response.status}, code ${code ?? "unknown"})`,
      {
        operation: path,
        reason: reasonForStatus(
          response.status,
          retryAfter ? Number(retryAfter) : undefined
        ),
      }
    );
  }
  const data = result.safeParse(parsed.data.result);
  if (!data.success) {
    throw new ExternalServiceError(`Invalid Cloudflare ${path} result`, {
      operation: path,
      reason: { _tag: "InvalidResponse" },
    });
  }
  return data.data;
};

const batch = z.object({
  messages: z.array(z.object({ body: z.string(), lease_id: z.string() })),
});

const deliveryIssue = z.object({
  payload: z.object({
    messageId: z.string(),
    recipient: z.string(),
    sender: z.string(),
  }),
  type: z.enum([
    "cf.email.sending.message.bounced",
    "cf.email.sending.message.complained",
    "cf.email.sending.message.failed",
    "cf.email.sending.message.rejected",
  ]),
});

export const logDeliveryIssues = internalAction({
  args: {},
  handler: async (ctx) => {
    const queue = encodeURIComponent(requireEnv("CLOUDFLARE_EMAIL_QUEUE_ID"));
    const token = requireEnv("CLOUDFLARE_QUEUES_API_TOKEN");
    const path = `queues/${queue}/messages`;
    const sender = requireEnv("EMAIL_FROM");
    const { messages } = await postCloudflare({
      body: { batch_size: 50, visibility_timeout_ms: 120_000 },
      path: `${path}/pull`,
      result: batch,
      token,
    });
    const acks = [];
    for (const { body, lease_id } of messages) {
      const json = await tryCatchRaw(() =>
        new Response(Buffer.from(body, "base64")).json()
      );
      const event = deliveryIssue.safeParse(json.data);
      if (!event.success) {
        log.warn("Unrecognized Cloudflare email event");
        continue;
      }
      const { payload, type } = event.data;
      if (payload.sender === sender) {
        const user = await ctx.runQuery(internal.users.queries.getUserByEmail, {
          email: payload.recipient,
        });
        log
          .with({ messageId: payload.messageId, userId: user?._id })
          .error(type);
      }
      acks.push({ lease_id });
    }
    if (acks.length) {
      await postCloudflare({
        body: { acks, retries: [] },
        path: `${path}/ack`,
        result: z.object({ ackCount: z.literal(acks.length) }),
        token,
      });
    }
  },
});
