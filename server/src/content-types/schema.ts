import { z } from "zod";
import { ValidationError } from "@learning/shared";

export const fieldSchema = z.discriminatedUnion("type", [
  z.object({ id: z.string(), type: z.literal("text"), label: z.string(), required: z.boolean().default(false), minLength: z.number().int().optional(), maxLength: z.number().int().optional() }),
  z.object({ id: z.string(), type: z.literal("number"), label: z.string(), required: z.boolean().default(false), min: z.number().optional(), max: z.number().optional() }),
  z.object({ id: z.string(), type: z.literal("boolean"), label: z.string(), required: z.boolean().default(false) }),
  z.object({ id: z.string(), type: z.literal("assetUrl"), label: z.string(), required: z.boolean().default(false) })
]);

export const contentTypeSchema = z.object({
  version: z.number().int().positive(),
  fields: z.array(fieldSchema).min(1)
});

export type ContentTypeDefinition = z.infer<typeof contentTypeSchema>;
export type EntryData = Record<string, unknown>;

export function parseContentTypeDefinition(value: unknown): ContentTypeDefinition {
  const definition = contentTypeSchema.parse(value);
  const ids = new Set(definition.fields.map((field) => field.id));
  if (ids.size !== definition.fields.length) throw new ValidationError("Field ids must be unique");
  return definition;
}

export function validateEntryData(definition: ContentTypeDefinition, data: EntryData) {
  const errors: Record<string, string> = {};
  for (const field of definition.fields) {
    const value = data[field.id];
    if (field.required && (value === undefined || value === null || value === "")) {
      errors[field.id] = "Required";
      continue;
    }
    if (value === undefined || value === null || value === "") continue;
    if (field.type === "text" || field.type === "assetUrl") {
      if (typeof value !== "string") errors[field.id] = "Expected string";
      if (typeof value === "string" && field.type === "text" && field.minLength && value.length < field.minLength) errors[field.id] = "Too short";
      if (typeof value === "string" && field.type === "text" && field.maxLength && value.length > field.maxLength) errors[field.id] = "Too long";
      if (typeof value === "string" && field.type === "assetUrl" && !value.startsWith("https://")) errors[field.id] = "Expected https URL";
    }
    if (field.type === "number" && typeof value !== "number") errors[field.id] = "Expected number";
    if (field.type === "boolean" && typeof value !== "boolean") errors[field.id] = "Expected boolean";
  }
  if (Object.keys(errors).length) throw new ValidationError("Entry data is invalid", { errors });
}
