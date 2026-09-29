import { PrismaClient } from "@prisma/client";
import { NotFoundError, type SessionUser } from "@learning/shared";
import { parseContentTypeDefinition, validateEntryData, type EntryData } from "../content-types/schema.js";
import { enqueuePublishWebhooks } from "../webhooks/service.js";

const prisma = new PrismaClient();

async function assertSpaceMember(spaceId: string, userId: string) {
  const member = await prisma.spaceMember.findUnique({ where: { spaceId_userId: { spaceId, userId } } });
  if (!member) throw new NotFoundError("Space");
}

export async function createEntry(actor: SessionUser, input: { spaceId: string; contentTypeApiId: string; slug: string; data: EntryData }) {
  await assertSpaceMember(input.spaceId, actor.id);
  const contentType = await prisma.contentType.findUnique({ where: { spaceId_apiId: { spaceId: input.spaceId, apiId: input.contentTypeApiId } } });
  if (!contentType) throw new NotFoundError("Content type");
  const definition = parseContentTypeDefinition(contentType.schema);
  validateEntryData(definition, input.data);
  return prisma.entry.create({
    data: { spaceId: input.spaceId, contentTypeId: contentType.id, slug: input.slug, data: input.data }
  });
}

export async function updateEntry(actor: SessionUser, entryId: string, data: EntryData) {
  const entry = await prisma.entry.findUnique({ where: { id: entryId }, include: { contentType: true } });
  if (!entry) throw new NotFoundError("Entry");
  await assertSpaceMember(entry.spaceId, actor.id);
  validateEntryData(parseContentTypeDefinition(entry.contentType.schema), data);
  return prisma.entry.update({ where: { id: entry.id }, data: { data, version: { increment: 1 }, status: "DRAFT" } });
}

export async function publishEntry(actor: SessionUser, entryId: string) {
  const entry = await prisma.entry.findUnique({ where: { id: entryId }, include: { contentType: true, space: true } });
  if (!entry) throw new NotFoundError("Entry");
  await assertSpaceMember(entry.spaceId, actor.id);
  validateEntryData(parseContentTypeDefinition(entry.contentType.schema), entry.data as EntryData);
  const published = await prisma.entry.update({ where: { id: entry.id }, data: { status: "PUBLISHED", publishedAt: new Date() }, include: { contentType: true, space: true } });
  await enqueuePublishWebhooks(entry.spaceId, { entryId: entry.id, contentType: entry.contentType.apiId, slug: entry.slug, version: published.version });
  return published;
}

export async function unpublishEntry(actor: SessionUser, entryId: string) {
  const entry = await prisma.entry.findUnique({ where: { id: entryId } });
  if (!entry) throw new NotFoundError("Entry");
  await assertSpaceMember(entry.spaceId, actor.id);
  return prisma.entry.update({ where: { id: entry.id }, data: { status: "DRAFT", publishedAt: null } });
}
