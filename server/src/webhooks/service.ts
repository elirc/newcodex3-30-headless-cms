import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export async function enqueuePublishWebhooks(spaceId: string, payload: Record<string, unknown>) {
  const endpoints = await prisma.webhookEndpoint.findMany({ where: { spaceId, active: true, events: { has: "entry.published" } } });
  return Promise.all(endpoints.map((endpoint) => prisma.webhookDelivery.create({
    data: { endpointId: endpoint.id, event: "entry.published", payload }
  })));
}

export function signWebhookPayload(secret: string, payload: unknown) {
  return crypto.createHmac("sha256", secret).update(JSON.stringify(payload)).digest("hex");
}

export async function deliverPendingWebhooks(limit = 25) {
  const deliveries = await prisma.webhookDelivery.findMany({
    where: { status: { in: ["PENDING", "FAILED"] }, nextAttemptAt: { lte: new Date() } },
    include: { endpoint: true },
    take: limit,
    orderBy: { createdAt: "asc" }
  });

  for (const delivery of deliveries) {
    try {
      const signature = signWebhookPayload(delivery.endpoint.secret, delivery.payload);
      const response = await fetch(delivery.endpoint.url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-cms-signature": signature },
        body: JSON.stringify({ event: delivery.event, payload: delivery.payload })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await prisma.webhookDelivery.update({ where: { id: delivery.id }, data: { status: "SENT", attempts: { increment: 1 } } });
    } catch (error) {
      const attempts = delivery.attempts + 1;
      await prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: "FAILED",
          attempts,
          lastError: error instanceof Error ? error.message : "Unknown error",
          nextAttemptAt: new Date(Date.now() + Math.min(60_000 * 2 ** attempts, 3_600_000))
        }
      });
    }
  }
  return { processed: deliveries.length };
}
