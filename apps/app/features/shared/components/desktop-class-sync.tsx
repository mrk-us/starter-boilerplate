"use client";

import { useEffect } from "react";

/**
 * Keeps the `wco` root class in step with the Window Controls Overlay, which
 * entering fullscreen hides. The root layout sets the first value before
 * hydration, so this handles only later changes.
 */
export const DesktopClassSync = () => {
  useEffect(() => {
    const overlay = navigator.windowControlsOverlay;

    if (!overlay) {
      return;
    }

    const update = () => {
      document.documentElement.classList.toggle("wco", overlay.visible);
    };

    update();
    overlay.addEventListener("geometrychange", update);

    return () => overlay.removeEventListener("geometrychange", update);
  }, []);

  return null;
};
