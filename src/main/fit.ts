// Fit to the screen (owner 7 Dec: on the laptop half the board was cut off). The board is laid out for a 1360 × 860
// window; a smaller window zooms the whole page out so everything shows as it does on the big screen, just smaller.
export const DESIGN = { w: 1360, h: 860 };

export const fitFactor = (w: number, h: number) => Math.min(1, w / DESIGN.w, h / DESIGN.h);

/** The zoom after a resize: the new fit, times whatever the owner chose with ⌘+ / ⌘− on top of the old fit. */
export const nextZoom = (current: number, oldFit: number, newFit: number) => newFit * (current / oldFit);

/** Smaller than the big screen (owner 7 Dec: on the laptop three sessions open at once were unreadable): three or more
 *  sessions show as cards that open in focus. Separate from shrinking, which only starts below 1360 × 860. */
export const isSmall = (w: number, h: number) => w < 1700 || h < 1050;
