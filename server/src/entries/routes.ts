import { Router } from "express";
import { z } from "zod";
import { asyncRoute, requireAuth, type AuthedRequest } from "@learning/shared";
import { createEntry, publishEntry, unpublishEntry, updateEntry } from "./service.js";

const router = Router();

router.post("/", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const input = z.object({ spaceId: z.string(), contentTypeApiId: z.string(), slug: z.string(), data: z.record(z.unknown()) }).parse(req.body);
  res.status(201).json({ entry: await createEntry(req.user!, input) });
}));

router.put("/:entryId", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const data = z.record(z.unknown()).parse(req.body.data);
  res.json({ entry: await updateEntry(req.user!, req.params.entryId, data) });
}));

router.post("/:entryId/publish", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  res.json({ entry: await publishEntry(req.user!, req.params.entryId) });
}));

router.post("/:entryId/unpublish", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  res.json({ entry: await unpublishEntry(req.user!, req.params.entryId) });
}));

export default router;
