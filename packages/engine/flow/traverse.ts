import {
  FrameworkNode,
  isAutoTraverseNode,
  LoopNode,
  StepperConfig,
} from '../nodes';
import { buildMessages } from '../i18n';
import { getValue } from '../resolve';
import {
  Context,
  ContextData,
  ExperimentFlow,
  FlowHandlers,
  FlowStep,
  InLoopState,
  InNodeState,
  InPathState,
  State,
} from '../types';
import { shuffle } from '../utils';
import { mergeContext, withCurrentItem } from './context';
import { evaluateFormula } from './formulas';
import {
  getChildNodes,
  getNextSequentialNode,
  getNode,
  getStartNode,
  getTemplateNode,
  getWinnerFork,
  getWinnerNode,
} from './graph';
import { computeScreenShuffles } from './shuffles';
import { computePathVisibility, countChainFromNode } from './visibility';

export type { FlowHandlers };

// The chain a node was entered in has no next node. Distinct from `end`, which
// always means the run is over: a path or loop reads an exit as "this child or
// iteration is finished" and moves on, and the root turns it into `end`. Never
// a resting state, so it stays out of `State`.
type ChainExit = { type: 'exit' };
type Moved = Omit<FlowStep, 'state'> & { state: State | ChainExit };

// Keys that would mutate the prototype chain rather than set an own property
// when used as object keys in deepMerge (see nestData → mergeContext). An
// iteration key resolving to one of these would cause prototype pollution, so
// we reject it and fall back to the 1-based index instead.
const RESERVED_ITER_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Resolve the iteration key used as the data-path segment and in
 * `context.loops[loopId].order` for a single loop value.
 *
 * - Plain-string values use the string itself (unchanged behavior).
 * - Object values use `String(value[itemKey])` when `itemKey` is set and the
 *   property is present; otherwise they fall back to the 1-based index.
 * - A resolved key that collides with a reserved object-prototype key falls
 *   back to the 1-based index to avoid prototype pollution downstream.
 */
export function resolveIterKey(
  value: string | Record<string, unknown>,
  index: number,
  itemKey?: string,
): string {
  const fallback = String(index + 1);

  let key = fallback;
  if (typeof value === 'object' && value !== null) {
    if (itemKey != null) {
      const keyValue = value[itemKey];
      if (keyValue != null) key = String(keyValue);
    }
  } else {
    key = String(value);
  }

  return RESERVED_ITER_KEYS.has(key) ? fallback : key;
}

/**
 * Resolve a loop node's iteration values. Static loops use their literal
 * `values`; dynamic loops read `dataKey` from context. The dynamic source is
 * runtime-checked: a non-array value (e.g. a participant submitted a string or
 * object) resolves to an empty list so the loop is skipped rather than crashing
 * on `.length` / `.map`.
 */
function resolveLoopValues(
  props: LoopNode['props'],
  context: Context,
): (string | Record<string, unknown>)[] {
  if (props.type === 'static') return props.values;
  const resolved = getValue(props.dataKey, context);
  return Array.isArray(resolved) ? resolved : [];
}

function nestData(
  context: Context,
  dataPath: string[] | undefined,
  key: string,
  data: Record<string, unknown>,
): Context {
  const keys = [...(dataPath ?? []), key];
  const nested = keys.reduceRight<Record<string, unknown>>(
    (acc, k) => ({ [k]: acc }),
    data,
  );
  return mergeContext(context, { data: nested });
}

function shouldAutoTraverse(step: FlowStep): boolean {
  const { state } = step;
  return state.type === 'in-node' && isAutoTraverseNode(state.node);
}

function initialState(
  experiment: ExperimentFlow,
  context: Context,
  node: FrameworkNode,
): State {
  switch (node.type) {
    case 'start':
    case 'checkpoint':
    case 'screen':
    case 'compute':
    case 'data':
    case 'branch':
    case 'fork': {
      return { type: 'in-node' as const, node };
    }
    case 'loop': {
      const template = getTemplateNode(experiment, node.id);

      if (!template) {
        throw new Error('Loop node must have a template node');
      }

      const values = resolveLoopValues(node.props, context);

      return {
        type: 'in-loop' as const,
        node,
        values,
        template,
        index: 0,
        innerState: initialState(experiment, context, template),
      };
    }
    case 'path': {
      const children = getChildNodes(experiment, node.id);

      if (!children || children.length === 0) {
        throw new Error('Path node must have child nodes');
      }

      const childrenInOrder = node.props.randomized
        ? shuffle(children)
        : children;

      const {
        total: visibleTotal,
        branchContributions: visibleBranchContributions,
      } = computePathVisibility(experiment, context, childrenInOrder);

      return {
        type: 'in-path' as const,
        node,
        children: childrenInOrder,
        step: 0,
        innerState: initialState(experiment, context, childrenInOrder[0]),
        visibleStep: 0,
        visibleTotal,
        visibleBranchContributions,
      };
    }
    case 'end': {
      return { type: 'end' };
    }
  }
}

async function enterStep(step: FlowStep): Promise<Moved> {
  if (step.state.type === 'in-loop') {
    const { index, node, template } = step.state;

    // Recompute values using the current context — critical for nested loops
    // where the dataKey references a parent loop's item via @, since the parent's
    // loopData is only available in context at enterStep time, not at initialState time.
    const resolvedValues = resolveLoopValues(node.props, step.context);

    // When randomized, shuffle once on first entry (index === 0). The shuffled
    // order is then persisted in state.values and reused for every iteration,
    // so the presentation order is stable across the whole run. Subsequent
    // iterations advance via traverseInLoop, which reads state.values directly.
    const values =
      index === 0 && node.props.randomized
        ? shuffle(resolvedValues)
        : resolvedValues;

    // Skip the loop entirely when there are no values to iterate
    if (values.length === 0) {
      const ctx = mergeContext(step.context, {
        loops: { [node.id]: { order: [], values: [] } },
      });
      return exitToNextNode(
        step.experiment,
        ctx,
        node.id,
        step.dataPath ?? [],
        step.handlers,
      );
    }

    // order always holds key strings: the resolved iteration keys (string
    // values themselves, or the itemKey-derived keys for object values).
    const order = values.map((value, i) =>
      resolveIterKey(value, i, node.props.itemKey),
    );
    const contextWithItem = mergeContext(
      withCurrentItem(step.context, node.id, values, index),
      { loops: { [node.id]: { order, values } } },
    );

    // On first entry, reinitialize innerState with the updated context so nested
    // loops can correctly resolve their own dataKey against this loop's current item.
    // Then recursively call enterStep on it so nested loops also inject their
    // current item into context (otherwise loopData for the inner loop is never set).
    const freshInnerState =
      index === 0
        ? initialState(step.experiment, contextWithItem, template)
        : step.state.innerState;

    const innerStep = await enterStep({
      state: freshInnerState,
      experiment: step.experiment,
      context: contextWithItem,
      dataPath: step.dataPath,
      handlers: step.handlers,
    });

    if (innerStep.state.type === 'end') {
      return { ...step, state: innerStep.state, context: innerStep.context };
    }

    return {
      ...step,
      state: {
        ...step.state,
        values,
        innerState:
          innerStep.state.type === 'exit' ? { type: 'end' } : innerStep.state,
      },
      context: innerStep.context,
    };
  }
  if (step.state.type === 'in-path') {
    const { node, children, innerState } = step.state;
    const pathContext = mergeContext(step.context, {
      paths: {
        [node.id]: { order: children.map((child) => child.id) },
      },
    });

    // Enter the first child so its own context writes propagate back.
    // A loop at order 0 must write context.loops here, the same way
    // traverseInPath does when entering subsequent (order ≥ 1) children.
    const innerStep = await enterStep({
      state: innerState,
      experiment: step.experiment,
      context: pathContext,
      dataPath: [...(step.dataPath ?? []), node.id],
      handlers: step.handlers,
    });

    return settlePath({ ...step, state: step.state }, innerStep);
  }
  if (shouldAutoTraverse(step)) return await advance(step);

  if (step.state.type === 'in-node' && step.state.node.type === 'screen') {
    // computeScreenShuffles reads the *incoming* context.screenData to preserve
    // orders across loop iterations (reshuffleInLoop:false), so it must run
    // before we rebuild screenData below.
    const { shuffledOptions, shuffledForeachOrders } = computeScreenShuffles(
      step.experiment,
      step.context,
      step.state.node.props.slug,
    );

    // These maps are per-screen snapshots, not accumulated state. Deep-merging
    // them (via mergeContext) would let a previous screen's orders persist into
    // this screen and leak into its submitted <id>:order data. Overwrite each
    // map wholesale, and clear it entirely when this screen produces none.
    const screenData = { ...step.context.screenData };
    if (Object.keys(shuffledOptions).length > 0) {
      screenData.shuffledOptions = shuffledOptions;
    } else {
      delete screenData.shuffledOptions;
    }
    if (Object.keys(shuffledForeachOrders).length > 0) {
      screenData.shuffledForeachOrders = shuffledForeachOrders;
    } else {
      delete screenData.shuffledForeachOrders;
    }

    return { ...step, context: { ...step.context, screenData } };
  }

  return step;
}

async function exitToNextNode(
  experiment: ExperimentFlow,
  context: Context,
  nodeId: string,
  dataPath: string[],
  handlers?: FlowHandlers,
): Promise<Moved> {
  const nNode = getNextSequentialNode(experiment, nodeId);
  if (!nNode) {
    return { experiment, state: { type: 'exit' }, context, dataPath, handlers };
  }
  const nState = initialState(experiment, context, nNode);
  return enterStep({ state: nState, experiment, context, dataPath, handlers });
}

export async function traverse(
  step: FlowStep,
  data?: ContextData,
): Promise<FlowStep> {
  const moved = await advance(step, data);
  // The top-level chain running out of nodes ends the run.
  return isResting(moved) ? moved : { ...moved, state: { type: 'end' } };
}

function isResting(moved: Moved): moved is FlowStep {
  return moved.state.type !== 'exit';
}

async function advance(step: FlowStep, data?: ContextData): Promise<Moved> {
  const { state, experiment, context } = step;

  switch (state.type) {
    case 'end': {
      return step; // no-op, already at the end
    }
    case 'initial': {
      const startNodeId = data?.startNodeId as string | undefined;
      const startNode = startNodeId
        ? getNode(experiment, startNodeId)
        : getStartNode(experiment);

      if (!startNode || startNode.type !== 'start') {
        throw new Error(
          startNodeId
            ? `Start node not found: ${startNodeId}`
            : 'No start node found in experiment',
        );
      }

      return await enterStep({
        state: initialState(experiment, context, startNode),
        experiment,
        context,
        handlers: step.handlers,
      });
    }
    case 'in-node': {
      return await traverseInNode({ ...step, state }, data ?? {});
    }
    case 'in-path': {
      return await traverseInPath({ ...step, state }, data ?? {});
    }
    case 'in-loop': {
      return await traverseInLoop({ ...step, state }, data ?? {});
    }
  }
}

async function traverseInNode(
  step: FlowStep<InNodeState>,
  data: ContextData,
): Promise<Moved> {
  const { state, experiment, context } = step;
  switch (state.node.type) {
    case 'start': {
      const nNode = getNextSequentialNode(experiment, state.node.id);
      if (!nNode) {
        throw new Error('Start node must have a next node');
      }

      const nState = initialState(experiment, context, nNode);
      const nContext = mergeContext(context, {
        start: {
          group: state.node.props
            ? `${state.node.props.param.key}=${state.node.props.param.value}`
            : 'default',
        },
      });

      return await enterStep({
        state: nState,
        experiment,
        context: nContext,
        handlers: step.handlers,
      });
    }
    case 'checkpoint': {
      await step.handlers?.onCheckpoint?.(context, state.node.props.name);
      const nNode = getNextSequentialNode(experiment, state.node.id);

      const nContext = mergeContext(context, {
        checkpoints: {
          [state.node.props.name]: new Date().toISOString(),
        },
      });

      if (!nNode) return { ...step, context: nContext, state: { type: 'exit' } };

      const nState = initialState(experiment, nContext, nNode);
      return await enterStep({
        state: nState,
        experiment,
        context: nContext,
        handlers: step.handlers,
      });
    }
    case 'branch': {
      const { nNode, winnerId } = getWinnerNode(
        experiment,
        state.node,
        context,
      );

      if (!nNode) {
        throw new Error(
          'Branch node must have a next node for the winning branch',
        );
      }

      return await enterStep({
        experiment,
        state: initialState(experiment, context, nNode),
        context: mergeContext(context, {
          branches: {
            [state.node.id]: winnerId,
          },
        }),
        handlers: step.handlers,
      });
    }
    case 'fork': {
      const { nNode, winnerId } = await getWinnerFork(experiment, state.node);

      if (!nNode) {
        throw new Error('Fork node must have a next node for the winning fork');
      }

      return await enterStep({
        experiment,
        state: initialState(experiment, context, nNode),
        context: mergeContext(context, {
          forks: {
            [state.node.id]: winnerId,
          },
        }),
        handlers: step.handlers,
      });
    }
    case 'screen': {
      const nContext = nestData(
        context,
        step.dataPath,
        state.node.props.slug,
        data ?? {},
      );
      const nNode = getNextSequentialNode(experiment, state.node.id);
      if (!nNode) return { ...step, context: nContext, state: { type: 'exit' } };

      const nState = initialState(experiment, nContext, nNode);
      return await enterStep({
        state: nState,
        experiment,
        context: nContext,
        dataPath: step.dataPath,
        handlers: step.handlers,
      });
    }
    case 'compute': {
      const nodeOutputs: Record<string, unknown> = {};
      for (const computation of state.node.props.computations) {
        nodeOutputs[computation.outputKey] = evaluateFormula(
          computation.formula,
          context,
          nodeOutputs,
          step.dataPath,
        );
      }
      const nContext = nestData(
        context,
        step.dataPath,
        state.node.id,
        nodeOutputs,
      );
      const nNode = getNextSequentialNode(experiment, state.node.id);
      if (!nNode) return { ...step, context: nContext, state: { type: 'exit' } };
      const nState = initialState(experiment, nContext, nNode);
      return await enterStep({
        state: nState,
        experiment,
        context: nContext,
        dataPath: step.dataPath,
        handlers: step.handlers,
      });
    }
    case 'data': {
      const nContext = nestData(
        context,
        step.dataPath,
        state.node.id,
        state.node.props.data,
      );
      const nNode = getNextSequentialNode(experiment, state.node.id);
      if (!nNode) return { ...step, context: nContext, state: { type: 'exit' } };
      const nState = initialState(experiment, nContext, nNode);
      return await enterStep({
        state: nState,
        experiment,
        context: nContext,
        dataPath: step.dataPath,
        handlers: step.handlers,
      });
    }
    case 'end': {
      return { ...step, state: { type: 'end' } };
    }
  }
}

async function traverseInPath(
  step: FlowStep<InPathState>,
  data: ContextData,
): Promise<Moved> {
  const { state } = step;
  const inner = await advance(
    {
      state: state.innerState,
      experiment: step.experiment,
      context: step.context,
      dataPath: [...(step.dataPath ?? []), state.node.id],
      handlers: step.handlers,
    },
    data,
  );
  return settlePath(step, inner);
}

// Settles a path after its active child moved to `inner`: rests on the
// child's new state, enters the following children while they exit without
// resting, leaves the path after the last one, and ends the run when a child
// reached an end node.
async function settlePath(
  step: FlowStep<InPathState>,
  inner: Moved,
): Promise<Moved> {
  const { state, experiment, handlers } = step;
  const childPath = [...(step.dataPath ?? []), state.node.id];
  let current = inner;
  let previous = state.innerState;
  let index = state.step;

  while (current.state.type === 'exit') {
    // A branch inside the path may have navigated us directly to a later path
    // child (e.g. via branch-default). Advance from that child's position to
    // avoid revisiting it.
    if (previous.type === 'in-node') {
      const endedNodeId = previous.node.id;
      const childIndex = state.children.findIndex((c) => c.id === endedNodeId);
      if (childIndex > index) index = childIndex;
    }
    index += 1;
    if (index >= state.children.length) {
      return exitToNextNode(
        experiment,
        current.context,
        state.node.id,
        step.dataPath ?? [],
        handlers,
      );
    }
    previous = initialState(experiment, current.context, state.children[index]);
    current = await enterStep({
      state: previous,
      experiment,
      context: current.context,
      dataPath: childPath,
      handlers,
    });
  }

  if (current.state.type === 'end') {
    return { ...step, state: current.state, context: current.context };
  }

  if (index === state.step) {
    return {
      ...step,
      state: { ...state, innerState: current.state },
      context: current.context,
    };
  }

  // When the path child just entered is a branch, apply a delta between the
  // pre-computed contribution (which may be 0 for unresolvable conditions) and
  // the actual chain length determined now that the branch has been evaluated.
  const enteredChild = state.children[index];
  let visibleTotalDelta = 0;
  if (enteredChild.type === 'branch') {
    const precomputed = state.visibleBranchContributions[enteredChild.id] ?? 0;
    const actual =
      current.state.type === 'in-node'
        ? countChainFromNode(experiment, current.state.node.id, state.children)
        : 0;
    visibleTotalDelta = actual - precomputed;
  }

  return {
    ...step,
    state: {
      ...state,
      step: index,
      innerState: current.state,
      visibleStep: state.visibleStep + 1,
      visibleTotal: state.visibleTotal + visibleTotalDelta,
    },
    context: current.context,
  };
}

async function traverseInLoop(
  step: FlowStep<InLoopState>,
  data: ContextData,
): Promise<Moved> {
  const { state, experiment, context } = step;

  // __currentItem is already in context, injected by autoTraverse on entry
  // and updated here whenever advancing to the next iteration
  const iterKey = resolveIterKey(
    state.values[state.index],
    state.index,
    state.node.props.itemKey,
  );
  const { state: nInnerState, context: nContext } = await advance(
    {
      state: state.innerState,
      experiment,
      context,
      dataPath: [...(step.dataPath ?? []), state.node.id, iterKey],
      handlers: step.handlers,
    },
    data,
  );

  if (nInnerState.type === 'end') {
    return { ...step, state: nInnerState, context: nContext };
  }

  if (nInnerState.type === 'exit') {
    const nextIteration = state.index + 1;
    if (nextIteration < state.values.length) {
      const contextWithNextItem = withCurrentItem(
        nContext,
        state.node.id,
        state.values,
        nextIteration,
      );
      const nextInnerState = initialState(
        experiment,
        contextWithNextItem,
        state.template,
      );
      const nextIterKey = resolveIterKey(
        state.values[nextIteration],
        nextIteration,
        state.node.props.itemKey,
      );
      const innerStep = await enterStep({
        state: nextInnerState,
        experiment,
        context: contextWithNextItem,
        dataPath: [...(step.dataPath ?? []), state.node.id, nextIterKey],
        handlers: step.handlers,
      });
      if (innerStep.state.type === 'end') {
        return { ...step, state: innerStep.state, context: innerStep.context };
      }
      return {
        experiment,
        state: {
          ...state,
          index: nextIteration,
          innerState:
            innerStep.state.type === 'exit'
              ? { type: 'end' }
              : innerStep.state,
        },
        context: innerStep.context,
        dataPath: step.dataPath,
        handlers: step.handlers,
      };
    }

    // Clear currentItem when exiting the loop
    return exitToNextNode(
      experiment,
      nContext,
      state.node.id,
      step.dataPath ?? [],
      step.handlers,
    );
  }

  return {
    experiment,
    state: { ...state, innerState: nInnerState },
    context: nContext,
    dataPath: step.dataPath,
    handlers: step.handlers,
  };
}

// Curried helper for .then()-based chaining:
export function next(data?: ContextData) {
  return (step: FlowStep) => traverse(step, data);
}

export function selectStartNode(
  params: Record<string, string | string[] | undefined>,
  experiment: ExperimentFlow,
): string {
  const startNodes = experiment.nodes.filter((n) => n.type === 'start');
  for (const node of startNodes) {
    if (
      node.props &&
      Object.prototype.hasOwnProperty.call(params, node.props.param.key)
    ) {
      if (
        !node.props.param.value ||
        params[node.props.param.key] === node.props.param.value
      ) {
        return node.id;
      }
    }
  }
  return startNodes[0].id;
}

export async function startExperiment(
  experiment: ExperimentFlow,
  startNodeId?: string,
  handlers?: FlowHandlers,
  locale?: string,
): Promise<FlowStep> {
  const messages = buildMessages(experiment, locale);
  const context: Context =
    locale != null && messages != null ? { locale, messages } : {};
  return await traverse(
    { state: { type: 'initial' }, experiment, context, handlers },
    startNodeId ? { startNodeId } : undefined,
  );
}

export type ScreenView = {
  slug: string;
  screenKey: string;
  stepper: { config: StepperConfig; step: number; total: number } | null;
};

export function isEnded(step: FlowStep): boolean {
  const { leaf } = getLeafState(step.state);
  return leaf.type === 'end';
}

export function getScreenView(step: FlowStep): ScreenView | null {
  const { leaf: active } = getLeafState(step.state);
  if (active.type !== 'in-node' || active.node.type !== 'screen') return null;

  const slug = active.node.props.slug;
  const screenKey = [
    slug,
    ...Object.entries(step.context.loopData ?? {}).map(
      ([id, item]) => `${id}:${item.index}`,
    ),
  ].join('|');

  return { slug, screenKey, stepper: stepperPropsFromState(step.state) };
}

function stepperPropsFromState(
  state: State,
): { config: StepperConfig; step: number; total: number } | null {
  if (state.type === 'in-path' && state.node.props.stepper)
    return {
      config: state.node.props.stepper,
      step: state.visibleStep,
      total: state.visibleTotal,
    };
  if (state.type === 'in-loop' && state.node.props.stepper)
    return {
      config: state.node.props.stepper,
      step: state.index,
      total: state.values.length,
    };
  return null;
}

export function getLeafState(state: State): {
  segments: string[];
  leaf: State;
} {
  switch (state.type) {
    case 'in-path': {
      const { segments, leaf } = getLeafState(state.innerState);
      return {
        segments: [state.node.id, ...segments],
        leaf,
      };
    }
    case 'in-loop': {
      const iterKey = resolveIterKey(
        state.values[state.index],
        state.index,
        state.node.props.itemKey,
      );
      const { segments, leaf } = getLeafState(state.innerState);
      return {
        segments: [state.node.id, iterKey, ...segments],
        leaf,
      };
    }
    default: {
      return { segments: [], leaf: state };
    }
  }
}
