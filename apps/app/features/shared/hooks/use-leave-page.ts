"use client";

import { useCallback, useEffect, useState } from "react";

export const useLeavePage = () => {
  const [isLeaving, setIsLeaving] = useState(false);

  useEffect(() => {
    if (!isLeaving) {
      return;
    }

    const onPageShow = ({ persisted }: PageTransitionEvent) => {
      if (persisted) {
        setIsLeaving(false);
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [isLeaving]);

  const leavePage = useCallback((url: string) => {
    setIsLeaving(true);
    window.location.assign(url);
  }, []);

  return { isLeaving, leavePage };
};
