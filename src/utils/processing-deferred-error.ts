export class ProcessingDeferredError extends Error {
  constructor(public readonly delayMs: number) {
    super("PROCESSING_DEFERRED");
  }
}
