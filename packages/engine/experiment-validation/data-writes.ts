import { ValidationError } from './types';

// Screens, compute and data nodes write their keys into context.data with
// deepMerge (flow/context.ts): keys under one name merge, but a key written
// again replaces the earlier value. These checks compare a node's keys (full
// dotted paths) with the keys guaranteed to be written earlier in the run.

const overlaps = (a: string, b: string) =>
  a === b || a.startsWith(`${b}.`) || b.startsWith(`${a}.`);

export function overwriteErrors(
  writer: string,
  written: Iterable<string>,
  earlier: Set<string>,
): ValidationError[] {
  return [...written].flatMap((key) => {
    const hit = [...earlier].find((e) => overlaps(key, e));
    return hit === undefined
      ? []
      : [
          {
            code: 'data-overwrite',
            category: 'node' as const,
            message: `${writer} writes "$$${key}", but "$$${hit}" is already written earlier in the same run; the later write replaces it`,
          },
        ];
  });
}

// Disjoint keys under a name another node already wrote merge without loss,
// but two nodes now share one namespace in the exported data.
export function namespaceErrors(
  writer: string,
  namespace: string,
  written: string[],
  earlierKeys: Set<string>,
  earlierNamespaces: Set<string>,
): ValidationError[] {
  const shared = [...earlierNamespaces].some((n) => overlaps(namespace, n));
  const overwrites = written.some((k) =>
    [...earlierKeys].some((e) => overlaps(k, e)),
  );
  return written.length > 0 && shared && !overwrites
    ? [
        {
          code: 'data-namespace-collision',
          category: 'node',
          severity: 'warning',
          message: `${writer} writes under "$$${namespace}", which another node already writes to in the same run`,
        },
      ]
    : [];
}

// Siblings that all run (iterations of a static loop, children of a
// randomized path) start from the same earlier keys; each must not rewrite
// what a sibling before it wrote.
export function siblingOverwriteErrors(
  writer: string,
  siblingKeys: Set<string>[],
): ValidationError[] {
  const seen = new Set<string>();
  return siblingKeys.flatMap((keys) => {
    const errors = overwriteErrors(writer, keys, seen);
    keys.forEach((k) => seen.add(k));
    return errors;
  });
}
