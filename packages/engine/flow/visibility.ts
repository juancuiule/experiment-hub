import { Condition } from '../conditions';
import { FrameworkNode, LoopNode } from '../nodes';
import { getValue } from '../resolve';
import { Context, ExperimentFlow, InPathState, State } from '../types';
import { resolveLoopValues, withCurrentItem } from './context';
import {
  getChildNodes,
  getForkEdgeNode,
  getNextSequentialNode,
  getTemplateNode,
  getWinnerNode,
} from './graph';

// Returns false when any data key referenced by a condition is absent from context,
// meaning evaluateCondition would silently fall to branch-default for the wrong reason.
// Used to decide whether the stepper can already tell which arm a branch takes.
export function isConditionDataAvailable(
  condition: Condition,
  context: Context,
): boolean {
  switch (condition.type) {
    case 'simple': {
      try {
        return getValue(condition.dataKey, context) !== undefined;
      } catch {
        return false;
      }
    }
    case 'and':
    case 'or': {
      return condition.conditions.every((c) =>
        isConditionDataAvailable(c, context),
      );
    }
    case 'not': {
      return isConditionDataAvailable(condition.condition, context);
    }
  }

  return false;
}

// The path a chain runs in and the child it is in. A chain that reaches a
// later child continues from that child; one that exits moves to the next.
type PathScope = { children: FrameworkNode[]; index: number };

// Screens a participant sees from entering `node` until its chain leaves the
// enclosing container: the rest of the path for a `scope`, the rest of the
// loop iteration for null. A branch whose condition data is not collected yet
// counts as showing nothing, and a fork counts its longest arm; the stepper
// recounts after every screen, so both settle once the run resolves them.
function countFrom(
  experiment: ExperimentFlow,
  context: Context,
  node: FrameworkNode | null,
  scope: PathScope | null,
): number {
  if (!node) {
    if (!scope || scope.index + 1 >= scope.children.length) return 0;
    const index = scope.index + 1;
    return countFrom(experiment, context, scope.children[index], {
      ...scope,
      index,
    });
  }

  const childIndex = scope?.children.findIndex((c) => c.id === node.id) ?? -1;
  const inScope =
    scope && childIndex > scope.index ? { ...scope, index: childIndex } : scope;
  const after = () =>
    countFrom(
      experiment,
      context,
      getNextSequentialNode(experiment, node.id),
      inScope,
    );

  switch (node.type) {
    case 'end':
      return 0;
    case 'screen':
      return 1 + after();
    case 'start':
    case 'checkpoint':
    case 'compute':
    case 'data':
      return after();
    case 'branch': {
      const resolvable = node.props.branches.every((b) =>
        isConditionDataAvailable(b.config, context),
      );
      const { nNode } = resolvable
        ? getWinnerNode(experiment, node, context)
        : { nNode: null };
      return countFrom(experiment, context, nNode, inScope);
    }
    case 'fork':
      return Math.max(
        0,
        ...node.props.forks.map((f) =>
          countFrom(
            experiment,
            context,
            getForkEdgeNode(experiment, node.id, f.id),
            inScope,
          ),
        ),
      );
    case 'loop': {
      const values = resolveLoopValues(node.props, context);
      return countIterations(experiment, context, node, values, 0) + after();
    }
    case 'path': {
      const children = getChildNodes(experiment, node.id) ?? [];
      const inside =
        children.length > 0
          ? countFrom(experiment, context, children[0], { children, index: 0 })
          : 0;
      return inside + after();
    }
  }
}

function countIterations(
  experiment: ExperimentFlow,
  context: Context,
  loop: LoopNode,
  values: (string | Record<string, unknown>)[],
  from: number,
): number {
  const template = getTemplateNode(experiment, loop.id);
  let total = 0;
  for (let i = from; i < values.length; i++) {
    const itemContext = withCurrentItem(context, loop.id, values, i);
    total += countFrom(experiment, itemContext, template, null);
  }
  return total;
}

// Screens still to come after the one `state` rests on, until its chain
// leaves the enclosing container.
function countAfter(
  experiment: ExperimentFlow,
  context: Context,
  state: State,
  scope: PathScope | null,
): number {
  if (state.type === 'initial' || state.type === 'end') return 0;
  const next = getNextSequentialNode(experiment, state.node.id);
  const afterNode = countFrom(experiment, context, next, scope);
  switch (state.type) {
    case 'in-node':
      return afterNode;
    case 'in-loop':
      return (
        countAfter(experiment, context, state.innerState, null) +
        countIterations(
          experiment,
          context,
          state.node,
          state.values,
          state.index + 1,
        ) +
        afterNode
      );
    case 'in-path':
      return (
        countAfter(experiment, context, state.innerState, {
          children: state.children,
          index: state.step,
        }) + afterNode
      );
  }
}

// Screens a participant will still see in this path after the current one.
export function countPathScreensAfter(
  experiment: ExperimentFlow,
  context: Context,
  path: InPathState,
): number {
  return countAfter(experiment, context, path.innerState, {
    children: path.children,
    index: path.step,
  });
}
