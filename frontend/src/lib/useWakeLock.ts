import { useCallback, useEffect, useState } from "react";

// A device preference rather than account data: a kitchen tablet keeps it across reloads and sign-ins.
const preferenceKey = "tavoloflow:keep-screen-on";

function readPreference() {
  try {
    return localStorage.getItem(preferenceKey) === "on";
  } catch {
    return false;
  }
}

function savePreference(on: boolean) {
  try {
    if (on) localStorage.setItem(preferenceKey, "on");
    else localStorage.removeItem(preferenceKey);
  } catch {
    /* The switch still works for this page without storage. */
  }
}

// Remember the choice across screens, but only show the button as pressed while we hold a lock.
// A foreground refusal or release leaves the saved preference intact for the next visit.
export function useWakeLock() {
  const supported = "wakeLock" in navigator;
  const [requested, setRequested] = useState(() => supported && readPreference());
  const [status, setStatus] = useState<"off" | "held" | "failed">("off");

  useEffect(() => {
    if (!requested) return;
    let current: WakeLockSentinel | null = null;
    let generation = 0;

    function release() {
      // Ignore pending requests and release events from a previous visit to the foreground.
      generation++;
      const lock = current;
      current = null;
      void lock?.release();
    }

    function fail() {
      setStatus("failed");
      setRequested(false);
    }

    async function acquire() {
      if (document.visibilityState !== "visible" || current) return;
      const attempt = ++generation;
      try {
        const lock = await navigator.wakeLock.request("screen");
        if (attempt !== generation || document.visibilityState !== "visible") {
          void lock.release();
          return;
        }
        if (lock.released) return fail();
        current = lock;
        setStatus("held");
        lock.addEventListener("release", () => {
          if (current !== lock) return;
          current = null;
          if (document.visibilityState === "visible") fail();
          else setStatus("off");
        });
      } catch {
        if (attempt === generation && document.visibilityState === "visible") fail();
      }
    }

    function visibilityChanged() {
      if (document.visibilityState === "visible") void acquire();
      else {
        release();
        setStatus("off");
      }
    }
    void acquire();
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      document.removeEventListener("visibilitychange", visibilityChanged);
      release();
    };
  }, [requested]);

  const toggle = useCallback(() => {
    savePreference(!requested);
    setRequested(!requested);
    setStatus("off");
  }, [requested]);
  return { supported, enabled: status === "held", failed: status === "failed", toggle };
}
