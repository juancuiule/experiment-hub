import { LoopNode } from '../nodes';
import { getValue } from '../resolve';
import { Context } from '../types';

// Arrays are replaced wholesale, not recursively merged.
export function deepMerge<T extends object>(target: T, source: object): T {
  const result = { ...target } as T;
  for (const key of Object.keys(source) as (keyof T & string)[]) {
    const val = (source as any)[key];
    if (typeof val === 'object' && val !== null && !Array.isArray(val)) {
      result[key] = deepMerge((target[key] ?? {}) as any, val as any);
    } else {
      result[key] = val as T[typeof key];
    }
  }
  return result;
}

export function mergeContext(context: Context, toMerge: Context): Context {
  return deepMerge(context, toMerge);
}

export function withCurrentItem(
  context: Context,
  loopId: string,
  values: (string | Record<string, unknown>)[],
  index: number,
): Context {
  return mergeContext(context, {
    loopData: {
      [loopId]: { value: values[index], index },
    },
  });
}

export function withoutCurrentItem(context: Context, loopId: string): Context {
  const loopData = { ...context.loopData };
  delete loopData[loopId];
  return { ...context, loopData };
}

/**
 * Resolve a loop node's iteration values. Static loops use their literal
 * `values`; dynamic loops read `dataKey` from context. The dynamic source is
 * runtime-checked: a non-array value (e.g. a participant submitted a string or
 * object) resolves to an empty list so the loop is skipped rather than crashing
 * on `.length` / `.map`.
 */
export function resolveLoopValues(
  props: LoopNode['props'],
  context: Context,
): (string | Record<string, unknown>)[] {
  if (props.type === 'static') return props.values;
  const resolved = getValue(props.dataKey, context);
  return Array.isArray(resolved) ? resolved : [];
}
