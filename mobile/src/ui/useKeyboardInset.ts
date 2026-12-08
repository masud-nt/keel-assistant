import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

/** Height currently covered by the software keyboard (0 when hidden). Works with Android edge-to-edge,
 *  where the window is no longer resized for the keyboard. */
export function useKeyboardInset(): number {
  const [h, setH] = useState(0);
  useEffect(() => {
    const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const a = Keyboard.addListener(showEvt, (e) => setH(e.endCoordinates.height));
    const b = Keyboard.addListener(hideEvt, () => setH(0));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return h;
}
