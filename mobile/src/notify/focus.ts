import { ringAt, stopRing } from "./expo";
import { OWN } from "./respond";

/** The phone rings when a focus session is over, also with the screen off. */
export const ringWhenFocusEnds = (at: number, title: string): void => void ringAt(OWN.focus, at, "Focus time is up", title);
export const stopFocusRing = (): void => void stopRing(OWN.focus);
