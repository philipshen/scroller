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
  return open > 0 || Date.now() < until;
}
