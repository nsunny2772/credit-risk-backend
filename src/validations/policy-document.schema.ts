import { z } from "zod";

import { MAX_POLICY_FILE_SIZE } from "@constants/document.constants";

export const policyUploadMetadataSchema = z
  .object({
    originalName: z
      .string()
      .trim()
      .min(5)
      .max(255)
      .refine(
        (name) =>
          name.toLowerCase().endsWith(".pdf") &&
          !Array.from(name).some(
            (character) =>
              character === "/" ||
              character.charCodeAt(0) === 92 ||
              character.charCodeAt(0) < 32 ||
              character.charCodeAt(0) === 127,
          ),
      ),
    fileSize: z.number().int().min(1).max(MAX_POLICY_FILE_SIZE),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();

export const documentIdSchema = z.uuid();
