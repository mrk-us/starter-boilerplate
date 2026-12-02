import React from "react";

/**
 * useNotification
 * @param title The title of the notification.
 * @param options The options for the notification.
 * @returns A function to trigger the notification.
 */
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
