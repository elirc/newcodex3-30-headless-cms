import { Router } from "express";
import { asyncRoute } from "@learning/shared";
import { authenticateApiKey } from "../api-keys/service.js";
import { assertApiKeyRateLimit } from "./rateLimit.js";
import { listPublishedEntries } from "./service.js";

const router = Router();

router.get("/:version/spaces/:spaceSlug/entries/:contentTypeApiId", asyncRoute(async (req, res) => {
  if (req.params.version !== "v1") {
    res.status(404).json({ error: "API_VERSION_NOT_FOUND" });
    return;
  }
  const rawKey = req.header("authorization")?.replace("Bearer ", "");
  if (!rawKey) {
    res.status(401).json({ error: "API_KEY_REQUIRED" });
    return;
  }
  const apiKey = await authenticateApiKey(rawKey);
  await assertApiKeyRateLimit(apiKey.prefix);
  if (apiKey.space.slug !== req.params.spaceSlug) {
    res.status(404).json({ error: "SPACE_NOT_FOUND" });
    return;
  }
  res.json(await listPublishedEntries({ spaceId: apiKey.spaceId, contentTypeApiId: req.params.contentTypeApiId, apiVersion: "v1" }));
}));

export default router;
