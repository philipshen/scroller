/**
 * Holds story taps while a system sheet (the share sheet) is up, and for a
 * moment after it closes. On iOS the tap that dismisses the sheet can land on
 * the story under it, which would focus or unfocus the story.
 */
let open = 0;
let until = 0;

/** After the sheet closes, taps stay held this long. */
const AFTER_MS = 600;

/** Hold taps until `sheet` settles (and a moment after). */
export function holdTaps(sheet: Promise<unknown>) {
  open++;
  sheet.finally(() => {
    open--;
    until = Date.now() + AFTER_MS;
  });
}

/** True while taps on a story should do nothing. */
export function tapsHeld() {
  return open > 0 || Date.now() < until || gripped();
}

/**
 * A long-press hold on an open story (to swipe to the next one): while it lasts,
 * and a moment after the finger lifts, no button, link or picture under the
 * finger takes the release as a tap. The moment covers either order of the
 * release events (the button's and the story's).
 */
let grip = false;
let gripUntil = 0;
const GRIP_AFTER_MS = 150;

export function setGrip(on: boolean) {
  if (grip && !on) gripUntil = Date.now() + GRIP_AFTER_MS;
  grip = on;
}

/** True during a hold, and a moment after it ends. */
export function gripped() {
  return grip || Date.now() < gripUntil;
}
