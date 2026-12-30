import { v } from "convex/values";

export const softDeleteFields = { deletedAt: v.optional(v.number()) };
