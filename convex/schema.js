import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({
    userName: v.string(),
    email: v.string(),
    imageUrl: v.string(),
    membership: v.boolean(),
    customerId: v.optional(v.string()),
  }),
  pdfFiles: defineTable({
    fileId: v.string(),
    fileUrl: v.string(),
    storageId: v.string(),
    fileName: v.string(),
    createdBy: v.string(),
  }),
  documents: defineTable({
    // Optional so rows written before this field existed still validate.
    fileId: v.optional(v.string()),
    embedding: v.array(v.number()),
    text: v.string(),
    metadata: v.any(),
  }).vectorIndex("byEmbedding", {
    vectorField: "embedding",
    dimensions: 3072,
    filterFields: ["fileId"],
  }),
  notes: defineTable({
    fileId: v.string(),
    notes: v.any(),
    createdBy: v.string(),
  }),
  paymentRecord: defineTable({
    id: v.string(),
    customerId: v.string(),
    sessionId: v.string(),
  }),
});
