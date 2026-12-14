import { AsyncLocalStorage } from "node:async_hooks";

import type { RequestContext } from "@src/types/operations.types";

export const requestContext = new AsyncLocalStorage<RequestContext>();
