import { PrismaClient } from "@prisma/client";
import { NotFoundError } from "@learning/shared";

const prisma = new PrismaClient();

export async function listPublishedEntries(input: { spaceId: string; contentTypeApiId: string; apiVersion: "v1" }) {
  const contentType = await prisma.contentType.findUnique({ where: { spaceId_apiId: { spaceId: input.spaceId, apiId: input.contentTypeApiId } } });
  if (!contentType) throw new NotFoundError("Content type");
  const entries = await prisma.entry.findMany({
    where: { spaceId: input.spaceId, contentTypeId: contentType.id, status: "PUBLISHED" },
    orderBy: { publishedAt: "desc" }
  });
  return {
    apiVersion: input.apiVersion,
    items: entries.map((entry) => ({ id: entry.id, slug: entry.slug, data: entry.data, version: entry.version, publishedAt: entry.publishedAt }))
  };
}
