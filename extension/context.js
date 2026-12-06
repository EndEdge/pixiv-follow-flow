(() => {
  "use strict";
  const changes = new EventTarget();
  let stale = false;
  function isInvalidated(error) {
    return /extension context invalidated/i.test(
      String(error?.message || error),
    );
  }
  function invalidate() {
    if (stale) return;
    stale = true;
    changes.dispatchEvent(new Event("invalidated"));
  }
  function active() {
    if (stale) return false;
    try {
      if (globalThis.chrome?.runtime?.id) return true;
    } catch (error) {
      if (!isInvalidated(error)) throw error;
    }
    invalidate();
    return false;
  }
  function aborted() {
    return new DOMException(
      globalThis.PFFI18n?.t("extensionReloadRequired") ||
        "Refresh this page to continue.",
      "AbortError",
    );
  }
  function check() {
    if (!active()) throw aborted();
  }
  function normalizeError(error) {
    if (isInvalidated(error) || !active()) {
      invalidate();
      return aborted();
    }
    return error;
  }
  async function call(operation) {
    check();
    try {
      return await operation();
    } catch (error) {
      throw normalizeError(error);
    }
  }
  globalThis.PFFContext = {
    active,
    check,
    call,
    invalidate,
    isInvalidated,
    normalizeError,
    subscribe(callback) {
      changes.addEventListener("invalidated", callback);
      return () => changes.removeEventListener("invalidated", callback);
    },
  };
})();
