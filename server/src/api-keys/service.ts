import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { NotFoundError } from "@learning/shared";

const prisma = new PrismaClient();

function hashKey(key: string) {
  return crypto.createHash("sha256").update(key).digest("hex");
}

export async function createApiKey(input: { spaceId: string; name: string; scopes?: string[] }) {
  const raw = `cms_${crypto.randomBytes(32).toString("base64url")}`;
  const prefix = raw.slice(0, 12);
  const apiKey = await prisma.apiKey.create({
    data: { spaceId: input.spaceId, name: input.name, scopes: input.scopes ?? ["content:read"], prefix, keyHash: hashKey(raw) }
  });
  return { apiKey, raw };
}

export async function authenticateApiKey(raw: string) {
  const prefix = raw.slice(0, 12);
  const apiKey = await prisma.apiKey.findFirst({ where: { prefix, keyHash: hashKey(raw), revokedAt: null }, include: { space: true } });
  if (!apiKey) throw new NotFoundError("API key");
  await prisma.apiKey.update({ where: { id: apiKey.id }, data: { lastUsedAt: new Date() } });
  return apiKey;
}
