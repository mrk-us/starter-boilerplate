import type { ReactNode } from "react";

interface ElectronWindowProps {
  children: ReactNode;
}

/**
 * The desktop window frame, with a draggable strip for the native titlebar. It
 * renders the same markup on the server, web and desktop, and the `.electron`
 * root class does all the branching.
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
