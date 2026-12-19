import React from "react";

export const useNotification = (
  title: string,
  options?: NotificationOptions
): (() => void) | undefined => {
  const triggerNotification = React.useCallback(() => {
    if (!("Notification" in window)) {
      return;
    }

    if (Notification.permission === "granted") {
      return new Notification(title, options);
    }

    return Notification.requestPermission().then((permission) =>
      permission === "granted" ? new Notification(title, options) : undefined
    );
  }, [title, options]);

  if (!("Notification" in window)) {
    return undefined;
  }

  return triggerNotification;
};
