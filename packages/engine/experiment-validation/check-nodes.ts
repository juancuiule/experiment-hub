import {
  BranchNode,
  ComputeNode,
  ForkNode,
  FrameworkNode,
  LoopNode,
} from '../nodes';
import { ExperimentFlow } from '../types';
import { ValidationError } from './types';

function validateChildContainer<N extends BranchNode | ForkNode>(
  nodes: FrameworkNode[],
  nodeType: N['type'],
  getChildren: (node: N) => Array<{ id: string }>,
  childLabel: 'branch' | 'fork',
  childCollectionKey: 'branches' | 'forks',
) {
  const errors: ValidationError[] = [];
  nodes
    .filter((n): n is N => n.type === nodeType)
    .forEach((node) => {
      const children = getChildren(node);

      if (children.length === 0) {
        errors.push({
          code: `empty-${childLabel}`,
          category: childLabel,
          nodeType,
          message: `${nodeType} node "${node.id}" has no ${childCollectionKey} defined`,
        });
      }

      const seenIds = new Set<string>();
      children.forEach((child) => {
        if (seenIds.has(child.id)) {
          errors.push({
            code: `duplicate-${childLabel}-id`,
            category: childLabel,
            nodeType,
            message: `${nodeType} node "${node.id}" has duplicate ${childLabel} id "${child.id}" in ${childCollectionKey}: ${JSON.stringify(children)}`,
          });
        }
        seenIds.add(child.id);
      });
    });
  return errors;
}

// Structural validation of compute nodes that is independent of the data flow:
// duplicate output keys within a node, duplicate lookup-table keys, and invalid
// sample sizes. Reference availability inside formulas is handled separately by
// check-references, which needs the walk to know what data is in scope.
function checkComputeNodes(nodes: FrameworkNode[]): ValidationError[] {
  const errors: ValidationError[] = [];

  nodes
    .filter((n): n is ComputeNode => n.type === 'compute')
    .forEach((node) => {
      const seenOutputKeys = new Set<string>();
      for (const { outputKey, formula } of node.props.computations) {
        if (seenOutputKeys.has(outputKey)) {
          errors.push({
            code: 'duplicate-output-key',
            category: 'node',
            nodeType: 'compute',
            message: `Compute "${node.id}" has duplicate outputKey "${outputKey}"`,
          });
        }
        seenOutputKeys.add(outputKey);

        if (formula.type === 'lookup') {
          const seenWhen = new Set<number>();
          for (const entry of formula.table) {
            const key = Number(entry.when);
            if (seenWhen.has(key)) {
              errors.push({
                code: 'duplicate-lookup-key',
                category: 'node',
                nodeType: 'compute',
                message: `Compute "${node.id}" output "${outputKey}" has duplicate lookup key "${entry.when}"`,
              });
            }
            seenWhen.add(key);
          }
        }

        if (formula.type === 'sample') {
          if (typeof formula.n === 'number') {
            if (!Number.isInteger(formula.n) || formula.n <= 0) {
              errors.push({
                code: 'invalid-sample-size',
                category: 'node',
                nodeType: 'compute',
                message: `Compute "${node.id}" output "${outputKey}" has sample size n="${formula.n}", but n must be a positive integer`,
              });
            }
          }
        }

        if (formula.type === 'split') {
          if (!Number.isInteger(formula.n) || formula.n <= 0) {
            if (typeof formula.n === 'number') {
              errors.push({
                code: 'invalid-split-size',
                category: 'node',
                nodeType: 'compute',
                message: `Compute "${node.id}" output "${outputKey}" has split n="${formula.n}", but it must be a positive integer`,
              });
            }
          } else if (
            formula.mode === 'into' &&
            Array.isArray(formula.input) &&
            formula.n > formula.input.length
          ) {
            // Statically known overflow: more bins than items. Dynamic inputs
            // can't be checked here and fall back to dropping empty bins.
            errors.push({
              code: 'split-bins-exceed-items',
              category: 'node',
              nodeType: 'compute',
              message: `Compute "${node.id}" output "${outputKey}" splits ${formula.input.length} items into ${formula.n} bins; n must not exceed the number of items`,
            });
          }
        }
      }
    });

  return errors;
}

// For static loops that set an itemKey, every object value must carry that
// property — otherwise the iteration key cannot be resolved and data would
// silently land under a 1-based index. Caught statically at startup.
// (Dynamic loops are validated at runtime via a silent index fallback.)
function checkLoopNodes(nodes: FrameworkNode[]): ValidationError[] {
  const errors: ValidationError[] = [];

  nodes
    .filter((n): n is LoopNode => n.type === 'loop')
    .forEach((node) => {
      const { props } = node;
      if (props.type !== 'static' || props.itemKey == null) return;
      const itemKey = props.itemKey;

      props.values.forEach((value, index) => {
        if (typeof value !== 'object' || value === null) return;
        // Mirror resolveIterKey: a missing OR null/undefined property value
        // cannot produce a usable key and silently falls back to the index at
        // runtime, so both cases are flagged here.
        if ((value as Record<string, unknown>)[itemKey] == null) {
          errors.push({
            code: 'loop-item-key-missing',
            category: 'node',
            nodeType: 'loop',
            message: `Loop "${node.id}" sets itemKey "${itemKey}" but value at index ${index} is missing that property (or its value is null/undefined): ${JSON.stringify(value)}`,
          });
        }
      });
    });

  return errors;
}

// selectForkByWeight (flow/graph.ts) draws against the sum of weights: a zero
// or negative weight distorts every arm's odds, and a non-finite one breaks
// the draw (NaN always falls through to the last fork).
function checkForkWeights(nodes: FrameworkNode[]): ValidationError[] {
  return nodes
    .filter((n): n is ForkNode => n.type === 'fork')
    .flatMap((node) =>
      node.props.forks
        .filter(
          (f) =>
            f.weight !== undefined &&
            !(Number.isFinite(f.weight) && f.weight > 0),
        )
        .map((f) => ({
          code: 'invalid-fork-weight',
          category: 'fork' as const,
          nodeType: 'fork' as const,
          message: `Fork node "${node.id}" gives fork "${f.id}" weight ${f.weight}, but a weight must be a positive finite number (omit it for 1)`,
        })),
    );
}

const REQUIRE_AT_LEAST_ONE: FrameworkNode['type'][] = ['start', 'end'];

export function checkNodes({ nodes }: ExperimentFlow): ValidationError[] {
  const errors: ValidationError[] = [];

  const nodesById = new Map<string, FrameworkNode[]>();
  nodes.forEach((node) => {
    const existing = nodesById.get(node.id) ?? [];
    nodesById.set(node.id, [...existing, node]);
  });
  nodesById.forEach((group, id) => {
    if (group.length > 1) {
      errors.push({
        code: 'duplicate-node-id',
        category: 'node',
        message: `Duplicate node id "${id}" found in nodes: ${group.map((n) => JSON.stringify(n)).join(', ')}`,
      });
    }
  });

  REQUIRE_AT_LEAST_ONE.forEach((type) => {
    if (!nodes.some((node) => node.type === type)) {
      errors.push({
        code: `missing-${type}`,
        category: 'node',
        message: `Flow has no ${type} node`,
        nodeType: type,
      });
    }
  });

  const branchErrors = validateChildContainer<BranchNode>(
    nodes,
    'branch',
    (n) => n.props.branches,
    'branch',
    'branches',
  );

  const forkErrors = validateChildContainer<ForkNode>(
    nodes,
    'fork',
    (n) => n.props.forks,
    'fork',
    'forks',
  );

  errors.push(
    ...branchErrors,
    ...forkErrors,
    ...checkForkWeights(nodes),
    ...checkComputeNodes(nodes),
    ...checkLoopNodes(nodes),
  );

  return errors;
}
