import type { ComponentChildren } from 'preact';

export function Section({ title, color, action, children }: { title: string; color?: string; action?: ComponentChildren; children: ComponentChildren }) {
  return (
    <>
      <div class="s7"><span class="lbl" style={color ? { color } : undefined}>{title}</span><hr />{action}</div>
      <div class="g7">{children}</div>
    </>
  );
}
