import type { ReactNode } from "react";

interface ElectronWindowProps {
  children: ReactNode;
}

/**
 * The desktop window frame. A pass-through in a browser (`display: contents`);
 * under the Electron shell the `.electron` root class turns it into a fixed,
 * non-scrolling frame with a draggable strip reserved for the native titlebar.
 *
 * Deliberately server-rendered and free of runtime checks: identical markup on
 * web and desktop, with the root class doing all the branching.
 */
export const ElectronWindow = ({ children }: ElectronWindowProps) => (
  <div className="electron:fixed electron:inset-0 electron:block electron:overflow-hidden electron:bg-page contents">
    <div
      aria-hidden="true"
      className="electron:fixed electron:inset-x-0 electron:top-0 electron:block electron:h-(--titlebar-height) electron:[app-region:drag] hidden"
    />
    <div className="electron:block electron:size-full electron:overflow-auto electron:pt-(--titlebar-height) contents">
      {children}
    </div>
  </div>
);
