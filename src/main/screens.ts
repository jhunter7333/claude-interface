// Reading Claude Code's own screens from the terminal. Case-insensitive throughout: 2.1.341 (10 Dec) wrote its footers
// in lowercase ("enter to select · esc to cancel"), and every exact-case check stopped seeing open boxes.
// "Do you want to " stays case-sensitive: the permission prompt capitalises it, and plain replies often say it lower.

/** A question or permission box's footer in the last lines: Enter there picks an answer. */
export const boxAtBottom = (screen: string) => /enter to select\b.*\besc to cancel/i.test(screen.split('\n').slice(-12).join('\n'));

/** Any sign of an open box anywhere in the capture. */
export const promptWords = (screen: string) => /enter to select|esc to cancel/i.test(screen) || /Do you want to /.test(screen);

/** The trust-this-folder screen (its last lines). It opens on "No, exit": the app never answers it. */
export const trustOpen = (bottom: string) => /yes, i trust this folder/i.test(bottom) && /enter to confirm/i.test(bottom);

/** The last step of a multi-question box: the old "Review your answers" page, or 2.1.341's "Submit answers" option. */
export const reviewOpen = (screen: string) => /review your answers|\b1\. submit answers\b/i.test(screen);

const flat = (t: string) => t.replace(/[│┃]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
/** The box is open and shows this question (the box border and line wrapping ignored). */
export const showsQuestion = (screen: string, question: string) => /enter to select/i.test(screen) && flat(screen).includes(flat(question).slice(0, 30));
