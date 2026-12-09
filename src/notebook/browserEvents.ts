const closeRequests = new Set<() => void>();
/** Browser integration double for the native CloseRequested event. */
export function emitBrowserNotebookCloseRequest(): void {
  closeRequests.forEach((request) => request());
}
export function onBrowserNotebookCloseRequest(request: () => void): () => void {
  closeRequests.add(request);
  return () => {
    closeRequests.delete(request);
  };
}
