import { StartNode } from '../nodes';
import { ExperimentFlow } from '../types';
import { ValidationError } from './types';

// Mirrors selectStartNode (flow/traverse.ts): the first start whose param key
// is in the query wins when its value matches or is empty (a wildcard for the
// key); with no match the run falls back to the first start node. A start
// that no query can select never runs.
function shadowingStart(
  starts: StartNode[],
  index: number,
): StartNode | 'fallback' | null {
  const { props } = starts[index];
  if (!props) return index === 0 ? null : 'fallback';
  const earlier = starts
    .slice(0, index)
    .find(
      (s) =>
        s.props?.param.key === props.param.key &&
        (s.props.param.value === '' ||
          s.props.param.value === props.param.value),
    );
  return earlier ?? null;
}

export function checkStartNodes({ nodes }: ExperimentFlow): ValidationError[] {
  const starts = nodes.filter((n): n is StartNode => n.type === 'start');
  return starts.flatMap((start, index) => {
    const shadow = shadowingStart(starts, index);
    if (shadow === null) return [];
    const reason =
      shadow === 'fallback'
        ? `it has no param, and a run without a matching param falls back to the first start node "${starts[0].id}"`
        : `start node "${shadow.id}" comes first and matches the same "${shadow.props!.param.key}" param`;
    return [
      {
        code: 'unreachable-start',
        category: 'node',
        nodeType: 'start',
        message: `Start node "${start.id}" can never be selected: ${reason}`,
      },
    ];
  });
}
