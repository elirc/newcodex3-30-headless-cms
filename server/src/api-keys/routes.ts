import { Router } from "express";
import { z } from "zod";
import { asyncRoute, requireAuth } from "@learning/shared";
import { createApiKey } from "./service.js";

const router = Router();

router.post("/", requireAuth, asyncRoute(async (req, res) => {
  const input = z.object({ spaceId: z.string(), name: z.string(), scopes: z.array(z.string()).optional() }).parse(req.body);
  res.status(201).json(await createApiKey(input));
}));

export default router;
