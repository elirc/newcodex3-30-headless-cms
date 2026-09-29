import { Router } from "express";
import { z } from "zod";
import { asyncRoute, requireAuth, type AuthedRequest } from "@learning/shared";
import { createContentType, listContentTypes } from "./service.js";

const router = Router();

router.get("/:spaceId", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  res.json({ contentTypes: await listContentTypes(req.user!, req.params.spaceId) });
}));

router.post("/", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const input = z.object({ spaceId: z.string(), apiId: z.string(), name: z.string(), schema: z.unknown() }).parse(req.body);
  res.status(201).json({ contentType: await createContentType(req.user!, input) });
}));

export default router;
