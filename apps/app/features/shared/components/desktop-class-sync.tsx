"use client";

import { useEffect } from "react";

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
