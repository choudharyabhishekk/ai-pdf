import {
  action,
  internalMutation,
  internalQuery,
} from "./_generated/server.js";
import { internal } from "./_generated/api.js";
import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import { TaskType } from "@google/generative-ai";
import { v } from "convex/values";

// text-embedding-004 was retired for embedContent. gemini-embedding-001
// produces 3072-dimensional vectors (must match schema.js).
const EMBEDDING_MODEL = "gemini-embedding-001";
const INSERT_BATCH_SIZE = 100;

function getEmbeddings(taskType) {
  const apiKey = process.env.CONVEX_GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error("Missing API key");
  }
  // Documents and queries must use different task types so the model maps
  // questions close to the passages that answer them. Do not pass `title`
  // here: the LangChain wrapper rejects it for any task type other than
  // RETRIEVAL_DOCUMENT.
  return new GoogleGenerativeAIEmbeddings({
    apiKey,
    model: EMBEDDING_MODEL,
    taskType,
  });
}

// Stores one row per chunk. `fileId` is a top-level field so the vector index
// can filter on it; this keeps search scoped to a single PDF.
export const insertChunks = internalMutation({
  args: { rows: v.array(v.any()) },
  handler: async (ctx, args) => {
    for (const row of args.rows) {
      await ctx.db.insert("documents", row);
    }
  },
});

// Fetches the stored text and metadata for the ids returned by vector search.
export const getChunks = internalQuery({
  args: { ids: v.array(v.id("documents")) },
  handler: async (ctx, args) => {
    const docs = await Promise.all(args.ids.map((id) => ctx.db.get(id)));
    return docs.filter(Boolean);
  },
});

export const ingest = action({
  args: {
    // [{ text: string, page: number }]
    chunks: v.array(v.object({ text: v.string(), page: v.number() })),
    fileId: v.string(),
  },
  handler: async (ctx, args) => {
    if (args.chunks.length === 0) {
      return "No text found in PDF";
    }

    const embeddings = getEmbeddings(TaskType.RETRIEVAL_DOCUMENT);
    // embedDocuments batches the requests internally.
    const vectors = await embeddings.embedDocuments(
      args.chunks.map((c) => c.text),
    );

    const rows = args.chunks.map((chunk, i) => ({
      fileId: args.fileId,
      text: chunk.text,
      embedding: vectors[i],
      metadata: { page: chunk.page, chunkIndex: i },
    }));

    for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
      await ctx.runMutation(internal.myActions.insertChunks, {
        rows: rows.slice(i, i + INSERT_BATCH_SIZE),
      });
    }

    return "Completed Embedding";
  },
});

export const search = action({
  args: {
    query: v.string(),
    fileId: v.string(),
    k: v.optional(v.number()),
  },
  // Explicit return type: without it, TypeScript infers the type through
  // `internal`, which depends on this module, and drops `search` from `api`.
  /**
   * @returns {Promise<Array<{ text: string, page: number | null, score: number }>>}
   */
  handler: async (ctx, args) => {
    const limit = args.k ?? 8;

    const embeddings = getEmbeddings(TaskType.RETRIEVAL_QUERY);
    const queryVector = await embeddings.embedQuery(args.query);

    // Filter inside the index so only this PDF's chunks are candidates.
    const hits = await ctx.vectorSearch("documents", "byEmbedding", {
      vector: queryVector,
      limit,
      filter: (q) => q.eq("fileId", args.fileId),
    });

    if (hits.length === 0) {
      return [];
    }

    const docs = await ctx.runQuery(internal.myActions.getChunks, {
      ids: hits.map((h) => h._id),
    });

    // vectorSearch returns hits best-first; keep that order and attach scores.
    const scoreById = new Map(hits.map((h) => [h._id, h._score]));
    return docs.map((doc) => ({
      text: doc.text,
      page: doc.metadata?.page ?? null,
      score: scoreById.get(doc._id) ?? 0,
    }));
  },
});
