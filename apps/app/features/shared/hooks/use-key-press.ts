import { useState } from "react";

import { useEventListener } from "./use-event-listener";

export const useKeyPress = (targetKey: string) => {
  // State for keeping track of whether key is pressed
  const [keyPressed, setKeyPressed] = useState(false);

  // If pressed key is our target key then set to true
  const downHandler = (event: KeyboardEvent) => {
    if (event.key === targetKey) {
      setKeyPressed(true);
    }
  };

  // If released key is our target key then set to false
  const upHandler = (event: KeyboardEvent) => {
    if (event.key === targetKey) {
      setKeyPressed(false);
    }
  };

  // Add event listeners
  useEventListener<KeyboardEvent>("keydown", downHandler);
  useEventListener<KeyboardEvent>("keyup", upHandler);

  return keyPressed;
};
