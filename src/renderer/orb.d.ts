export type OrbState = 'idle' | 'speaking' | 'listening' | 'thinking';
export function createOrb(canvas: HTMLCanvasElement, opts?: { state?: OrbState; palette?: 'purple' | 'blue' | 'red'; size?: number; density?: number; halo?: boolean }): { setState(s: OrbState): void; setPalette(p: string): void; stop(): void };
