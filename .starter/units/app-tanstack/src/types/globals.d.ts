interface CustomJwtSessionClaims {
  metadata: {
    setupComplete?: boolean;
  };
}

// Chromium Window Controls Overlay API; not in TypeScript's DOM lib yet.
interface WindowControlsOverlayGeometryChangeEvent extends Event {
  readonly titlebarAreaRect: DOMRect;
  readonly visible: boolean;
}

interface WindowControlsOverlay extends EventTarget {
  addEventListener: (
    type: "geometrychange",
    listener: (event: WindowControlsOverlayGeometryChangeEvent) => void,
    options?: boolean | AddEventListenerOptions
  ) => void;
  getTitlebarAreaRect: () => DOMRect;
  removeEventListener: (
    type: "geometrychange",
    listener: (event: WindowControlsOverlayGeometryChangeEvent) => void,
    options?: boolean | EventListenerOptions
  ) => void;
  readonly visible: boolean;
}

interface Navigator {
  readonly windowControlsOverlay?: WindowControlsOverlay;
}
