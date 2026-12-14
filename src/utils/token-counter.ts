import { getEncoding } from "js-tiktoken";

import { TOKENIZER_VERSION } from "@constants/chunking.constants";
import type { TokenCounter } from "@src/types/chunking.types";

let encoder: ReturnType<typeof getEncoding> | undefined;
export const createTokenCounter = (): TokenCounter => {
  encoder ??= getEncoding("cl100k_base");
  const encoding = encoder;
  const count = (text: string) => encoding.encode(text, [], []).length;
  return { version: TOKENIZER_VERSION, count };
};
