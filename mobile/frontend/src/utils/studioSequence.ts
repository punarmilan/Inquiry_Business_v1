import type { StudioImageSequence } from '../types/uiStudio';

export function sequenceTimeline(sequence: StudioImageSequence) {
  const { frames, reverse, pingPong, loop, speed = 1, fps = 8 } = sequence;
  const order = frames.map((_, i) => i);
  if (reverse) order.reverse();
  if (pingPong) order.push(...order.slice(1, -1).reverse());
  const steps = order.map(index => {
    const ms = sequence.mode === 'frames' ? Math.round(1000 / Math.max(0.5, fps)) : frames[index].durationMs ?? 2000;
    return { index, duration: Math.max(45, Math.round(ms / Math.max(0.25, speed))) };
  });
  const duration = steps.reduce((sum, step) => sum + step.duration, 0);
  const end = pingPong ? order[0] : order[order.length - 1];
  return { steps, end, at(time: number) {
    if (!duration || sequence.autoPlay === false) return order[0] ?? 0;
    if (loop === false && time >= duration) return end;
    let elapsed = time % duration;
    for (const step of steps) {
      if (elapsed < step.duration) return step.index;
      elapsed -= step.duration;
    }
    return end;
  } };
}
