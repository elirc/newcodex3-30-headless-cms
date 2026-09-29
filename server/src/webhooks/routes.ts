import { Router } from "express";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { asyncRoute, requireAuth } from "@learning/shared";
import { deliverPendingWebhooks } from "./service.js";

const prisma = new PrismaClient();
const router = Router();

router.post("/", requireAuth, asyncRoute(async (req, res) => {
  const input = z.object({ spaceId: z.string(), url: z.string().url(), secret: z.string().min(16), events: z.array(z.string()).default(["entry.published"]) }).parse(req.body);
  res.status(201).json({ endpoint: await prisma.webhookEndpoint.create({ data: input }) });
}));

router.post("/deliver", asyncRoute(async (_req, res) => {
  res.json(await deliverPendingWebhooks());
}));

export default router;
