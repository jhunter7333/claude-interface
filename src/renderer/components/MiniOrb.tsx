import { useEffect, useRef } from 'preact/hooks';
import { attachOrb, type OrbHandle, type OrbMotion, type OrbStyle, type Role, type Tone } from '../miniorb';

export function MiniOrb({ style, role, motion, size, tone }: { style: OrbStyle; role: Role; motion: OrbMotion; size: number; tone?: Tone }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const orb = useRef<OrbHandle | null>(null);
  useEffect(() => {
    orb.current = attachOrb(ref.current!, style, role, motion, tone);
    return () => orb.current?.detach();
  }, [style]);
  useEffect(() => { orb.current?.set(role, motion, tone); }, [role, motion, tone]);
  return <canvas ref={ref} class="orb" width={size * 2} height={size * 2} style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true" />;
}
