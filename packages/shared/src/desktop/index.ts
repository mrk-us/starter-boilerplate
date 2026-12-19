export const DESKTOP_BRIDGE_VERSION = 1;

export const DesktopIpcChannels = {
  openExternal: "desktop:open-external",
  windowClose: "desktop:window-close",
  windowMinimize: "desktop:window-minimize",
  windowToggleMaximize: "desktop:window-toggle-maximize",
} as const;

export type DesktopPlatform = "darwin" | "win32" | "linux";

export interface DesktopWindowControls {
  close: () => void;
  minimize: () => void;
  toggleMaximize: () => void;
}

export interface DesktopBridge {
  readonly bridgeVersion: typeof DESKTOP_BRIDGE_VERSION;
  openExternal: (url: string) => Promise<void>;
  readonly platform: DesktopPlatform;
  readonly windowControls: DesktopWindowControls;
}

declare global {
  interface Window {
    desktop?: DesktopBridge;
  }
}
