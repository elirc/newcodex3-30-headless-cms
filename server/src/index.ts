import cors from "cors";
import express from "express";
import helmet from "helmet";
import { errorHandler } from "@learning/shared";
import apiKeyRoutes from "./api-keys/routes.js";
import contentTypeRoutes from "./content-types/routes.js";
import entryRoutes from "./entries/routes.js";
import publicRoutes from "./public-api/routes.js";
import webhookRoutes from "./webhooks/routes.js";

const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.WEB_ORIGIN ?? "http://localhost:5173", credentials: true }));
app.use(express.json({ limit: "2mb" }));
app.use((req, _res, next) => {
  req.user = { id: req.header("x-user-id") ?? "cms-user-1", email: req.header("x-user-email") ?? "cms@example.com", roles: ["admin"] };
  next();
});
app.get("/health", (_req, res) => res.json({ ok: true, service: "headless-cms" }));
app.use("/api/content-types", contentTypeRoutes);
app.use("/api/entries", entryRoutes);
app.use("/api/api-keys", apiKeyRoutes);
app.use("/api/webhooks", webhookRoutes);
app.use("/public", publicRoutes);
app.use(errorHandler);
app.listen(process.env.PORT ?? 4030, () => console.log("Headless CMS API listening"));
