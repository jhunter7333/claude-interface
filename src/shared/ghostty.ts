/** True if a Ghostty config binds ⌘` (super+backquote) to its quick terminal, on an uncommented line. */
export function ghosttyUsesBackquote(config: string): boolean {
  return config.split('\n').some(l => !l.trim().startsWith('#') && /keybind\s*=.*super\+backquote\s*=\s*toggle_quick_terminal/.test(l));
}
