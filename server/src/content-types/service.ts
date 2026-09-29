import { PrismaClient } from "@prisma/client";
import { NotFoundError, type SessionUser } from "@learning/shared";
import { parseContentTypeDefinition } from "./schema.js";

const prisma = new PrismaClient();

async function assertSpaceMember(spaceId: string, userId: string) {
  const member = await prisma.spaceMember.findUnique({ where: { spaceId_userId: { spaceId, userId } } });
  if (!member) throw new NotFoundError("Space");
}

export async function createContentType(actor: SessionUser, input: { spaceId: string; apiId: string; name: string; schema: unknown }) {
  await assertSpaceMember(input.spaceId, actor.id);
  const definition = parseContentTypeDefinition(input.schema);
  return prisma.contentType.create({ data: { spaceId: input.spaceId, apiId: input.apiId, name: input.name, schema: definition } });
}

export async function listContentTypes(actor: SessionUser, spaceId: string) {
  await assertSpaceMember(spaceId, actor.id);
  return prisma.contentType.findMany({ where: { spaceId }, orderBy: { apiId: "asc" } });
}
