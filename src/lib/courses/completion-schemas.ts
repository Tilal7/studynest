import { z } from "zod";

// `completed` is a boolean DESIRED STATE, never a percentage or count -
// the server is the only thing that ever computes progress (see
// docs/DATABASE.md "Progress derivation"); the client can only say
// "mark this one lesson complete" or "mark it incomplete".
export const setCompletionSchema = z
  .object({
    completed: z.boolean(),
  })
  .strict();

export type SetCompletionInput = z.infer<typeof setCompletionSchema>;
