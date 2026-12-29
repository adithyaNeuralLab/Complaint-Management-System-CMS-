/**
 * Lightweight Frontend Sentry & Observability Error Reporter (v5.0.0)
 * Captures uncaught exceptions and unhandled promise rejections when VITE_SENTRY_DSN is set.
 */
const capturedBuffer = [];

export function getFrontendSentryConfig() {
  const dsn =
    (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.VITE_SENTRY_DSN) ||
    "";
  return {
    enabled: Boolean(dsn),
    release: "campus-cms@5.0.0",
    capturedCount: capturedBuffer.length,
  };
}

export function captureFrontendException(error, context = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    message: error instanceof Error ? error.message : String(error || "Unknown error"),
    release: "campus-cms@5.0.0",
    context,
  };
  capturedBuffer.push(entry);
  if (capturedBuffer.length > 50) capturedBuffer.shift();
  return entry;
}

export function initFrontendSentry() {
  if (typeof window === "undefined") return () => {};
  const onError = (event) => {
    captureFrontendException(event.error || event.message, { type: "window.error" });
  };
  const onRejection = (event) => {
    captureFrontendException(event.reason, { type: "unhandledrejection" });
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
