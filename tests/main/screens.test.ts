import { test, expect } from 'vitest';
import { boxAtBottom, promptWords, trustOpen, reviewOpen, showsQuestion } from '../../src/main/screens';

// Captured from Claude Code 2.1.341 on 10 Dec (footers went lowercase; the review page lost its heading).
const NEW_BOX = `──────────
  Ask  Page   Widget   Submit
  │ Phone notifications on the Tailscale route need one small page added to your Home Screen. What should that page
  │ show?
  ❯ 1. List
       A scrollable list view on the Home Screen page.
    2. Button
    3. Type something else
  ↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel`;
const NEW_REVIEW = `  Ask  Page ✔   Widget ✔   Submit
  Page:    List
  Widget:  Yes
  ❯ 1. Submit answers
    2. Cancel
  ↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel`;
const NEW_TRUST = ` Security guide\n\n ❯ No, exit\n   Yes, I trust this folder\n\n enter to confirm · esc to cancel`;
const OLD_BOX = '←  ☐ Colour  ☐ Toppings  ✔ Submit  →\nWhich colour?\n❯ 1. Red\n  2. Blue\nEnter to select · Tab/Arrow keys to navigate · Esc to cancel';

test('a question box is seen in the old and the new (lowercase) wording', () => {
  expect(boxAtBottom(NEW_BOX)).toBe(true);
  expect(boxAtBottom(OLD_BOX)).toBe(true);
  expect(promptWords(NEW_BOX)).toBe(true);
  expect(boxAtBottom('⏺ Done.\n❯ \n  ? for shortcuts · esc to interrupt')).toBe(false);
});

test('the trust screen is seen in the new wording', () => {
  expect(trustOpen(NEW_TRUST)).toBe(true);
  expect(trustOpen(' ❯ No, exit\n   Yes, I trust this folder\n Enter to confirm · Esc to cancel')).toBe(true);
});

test('the review step: old heading or the new Submit answers option', () => {
  expect(reviewOpen(NEW_REVIEW)).toBe(true);
  expect(reviewOpen('Review your answers\n❯ 1. Submit answers')).toBe(true);
  expect(reviewOpen(NEW_BOX)).toBe(false);
});

test('the question is found even when the box border and wrapping split it', () => {
  expect(showsQuestion(NEW_BOX, 'Phone notifications on the Tailscale route need one small page added to your Home Screen. What should that page show?')).toBe(true);
  expect(showsQuestion(OLD_BOX, 'Which colour?')).toBe(true);
  expect(showsQuestion(NEW_BOX, 'Install Scriptable?')).toBe(false);
});
