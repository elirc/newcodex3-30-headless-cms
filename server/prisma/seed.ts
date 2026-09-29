import { PrismaClient } from "@prisma/client";
import { createApiKey } from "../src/api-keys/service.js";

const prisma = new PrismaClient();

async function main() {
  await prisma.webhookDelivery.deleteMany();
  await prisma.webhookEndpoint.deleteMany();
  await prisma.apiKey.deleteMany();
  await prisma.entry.deleteMany();
  await prisma.contentType.deleteMany();
  await prisma.spaceMember.deleteMany();
  await prisma.space.deleteMany();
  await prisma.user.deleteMany();

  const user = await prisma.user.create({ data: { id: "cms-user-1", email: "cms@example.com", name: "CMS User" } });
  const space = await prisma.space.create({ data: { slug: "docs-site", name: "Docs Site", members: { create: { userId: user.id, role: "owner" } } } });
  const contentType = await prisma.contentType.create({
    data: {
      spaceId: space.id,
      apiId: "article",
      name: "Article",
      schema: { version: 1, fields: [{ id: "title", type: "text", label: "Title", required: true }, { id: "body", type: "text", label: "Body", required: true }] }
    }
  });
  await prisma.entry.create({ data: { spaceId: space.id, contentTypeId: contentType.id, slug: "hello-world", status: "PUBLISHED", publishedAt: new Date(), data: { title: "Hello World", body: "Welcome to the CMS." } } });
  const { raw } = await createApiKey({ spaceId: space.id, name: "Demo key" });
  console.log({ apiKey: raw });
}

main().finally(async () => prisma.$disconnect());
