import {
  FrameworkEdge,
  isBranchConditionEdge,
  isBranchDefaultEdge,
  isForkEdge,
  isLoopEdge,
  isPathEdge,
  isSequentialEdge,
} from '../edges';
import { FrameworkNode } from '../nodes';
import { ExperimentFlow } from '../types';
import { isFrom } from './edge-helpers';
import { ValidationError } from './types';

// The nodes a chain reaches from `seeds` within one container: sequential,
// branch and fork edges keep a chain in the container it was entered in
// (traverse.ts enters the next node with the same dataPath). path-contains and
// loop-template open a new container and are not followed.
function chainFrom(seeds: string[], edges: FrameworkEdge[]): Set<string> {
  const chainEdges = edges.filter(
    (e) =>
      isSequentialEdge(e) ||
      isBranchConditionEdge(e) ||
      isBranchDefaultEdge(e) ||
      isForkEdge(e),
  );
  const reached = new Set(seeds);
  const queue = [...seeds];
  while (queue.length > 0) {
    const id = queue.shift()!;
    chainEdges
      .filter((e) => e.from.split('.')[0] === id && !reached.has(e.to))
      .forEach((e) => {
        reached.add(e.to);
        queue.push(e.to);
      });
  }
  return reached;
}

// A chain that runs out of nodes inside a path or loop ends that child or
// iteration and the container moves on; at top level it ends the run. A node
// may end a chain only when every chain that reaches it is inside a container.
// Nodes no chain reaches are reported as unreachable and still need an edge.
function nodesThatMayEndAChain(flow: ExperimentFlow): Set<string> {
  const { nodes, edges } = flow;
  const topLevel = chainFrom(
    nodes.filter((n) => n.type === 'start').map((n) => n.id),
    edges,
  );
  const inContainer = chainFrom(
    edges.filter((e) => isPathEdge(e) || isLoopEdge(e)).map(({ to }) => to),
    edges,
  );
  return new Set([...inContainer].filter((id) => !topLevel.has(id)));
}

const WITHOUT_SEQUENTIAL: FrameworkNode['type'][] = ['branch', 'fork', 'end'];
const WITH_OPTIONAL_SEQUENTIAL: FrameworkNode['type'][] = [
  'checkpoint',
  'screen',
  'compute',
  'data',
  'path',
  'loop',
];

const REQUIRED_SOURCE_TYPE: Partial<
  Record<FrameworkEdge['type'], FrameworkNode['type']>
> = {
  'branch-condition': 'branch',
  'branch-default': 'branch',
  'path-contains': 'path',
  'loop-template': 'loop',
  'fork-edge': 'fork',
};

export function checkEdgeWiring(flow: ExperimentFlow): ValidationError[] {
  const errors: ValidationError[] = [];

  const { nodes, edges } = flow;

  const nodesMap = new Map(nodes.map((n) => [n.id, n]));
  const mayEndAChain = nodesThatMayEndAChain(flow);

  // 1. Check sequential edges from each node:
  nodes.forEach((node) => {
    const outgoingSequential = edges
      .filter(isSequentialEdge)
      .filter(isFrom(node));

    const requiresSequential =
      node.type === 'start' ||
      (WITH_OPTIONAL_SEQUENTIAL.includes(node.type) &&
        !mayEndAChain.has(node.id));

    if (requiresSequential && outgoingSequential.length === 0) {
      errors.push({
        code: 'missing-edge',
        category: 'edge',
        nodeType: node.type,
        message: `${node.type} node "${node.id}" has no sequential outgoing edge`,
      });
    }

    if (
      WITHOUT_SEQUENTIAL.includes(node.type) &&
      outgoingSequential.length > 0
    ) {
      errors.push({
        code: 'invalid-edge',
        category: 'edge',
        nodeType: node.type,
        message: `${node.type} node "${node.id}" has ${outgoingSequential.length} sequential outgoing edge(s), but nodes of type "${node.type}" cannot have sequential edges`,
      });
    }

    if (
      !WITHOUT_SEQUENTIAL.includes(node.type) &&
      outgoingSequential.length > 1
    ) {
      errors.push({
        code: 'ambiguous-edge',
        category: 'edge',
        nodeType: node.type,
        message: `${node.type} node "${node.id}" has ${outgoingSequential.length} sequential outgoing edges; at most one is allowed`,
      });
    }
  });

  // 2. Check path-contains, loop-template, branch-condition/default, and fork edges from each node:
  nodes.forEach((node) => {
    switch (node.type) {
      case 'path': {
        const contains = edges.filter(isFrom(node)).filter(isPathEdge);
        if (contains.length === 0) {
          errors.push({
            code: 'missing-edge',
            category: 'edge',
            nodeType: 'path',
            message: `Path node "${node.id}" has no path-contains outgoing edges`,
          });
        }
        break;
      }

      case 'loop': {
        const templates = edges.filter(isFrom(node)).filter(isLoopEdge);
        if (templates.length !== 1) {
          const missing = templates.length == 0;
          errors.push({
            code: missing ? 'missing-edge' : 'duplicate-edge',
            category: 'edge',
            nodeType: 'loop',
            message: `Loop node "${node.id}" has ${missing ? 'no' : 'more than one'} loop-template outgoing edge`,
          });
        }
        break;
      }

      case 'fork': {
        const forkEdges = edges.filter(isFrom(node)).filter(isForkEdge);
        if (forkEdges.length < 2) {
          errors.push({
            code: 'missing-edge',
            category: 'edge',
            nodeType: 'fork',
            message: `Fork node "${node.id}" has ${forkEdges.length} fork-edge outgoing edges; at least two are required`,
          });
        }

        const forksIds = node.props.forks.map((f) => f.id);

        forkEdges.forEach((edge) => {
          const forkId = edge.from.split('.')[1];
          if (!forksIds.includes(forkId)) {
            errors.push({
              code: 'invalid-edge',
              category: 'edge',
              nodeType: 'fork',
              message: `Fork-edge "${edge.from}" references fork id "${forkId}" which does not exist in fork node "${node.id}"`,
            });
          }
        });

        forksIds.forEach((forkId) => {
          const hasForkEdge = forkEdges.some(
            (e) => e.from === `${node.id}.${forkId}`,
          );
          if (!hasForkEdge) {
            errors.push({
              code: 'unrouted-fork',
              category: 'fork',
              nodeType: 'fork',
              message: `Fork "${node.id}" has fork "${forkId}" with no corresponding fork-edge`,
            });
          }
        });
        break;
      }

      case 'branch': {
        const defaultEdges = edges
          .filter(isBranchDefaultEdge)
          .filter(isFrom(node));

        const conditionEdges = edges
          .filter(isBranchConditionEdge)
          .filter(isFrom(node));

        if (defaultEdges.length !== 1) {
          const missing = defaultEdges.length == 0;
          errors.push({
            code: missing ? 'missing-edge' : 'ambiguous-edge',
            category: 'edge',
            nodeType: 'branch',
            message: `Branch node "${node.id}" has ${missing ? 'no' : 'more than one'} branch-default outgoing edge`,
          });
        }

        if (conditionEdges.length === 0) {
          errors.push({
            code: 'missing-edge',
            category: 'edge',
            nodeType: 'branch',
            message: `Branch node "${node.id}" has no branch-condition outgoing edges`,
          });
        }

        const branchesIds = node.props.branches.map((b) => b.id);

        conditionEdges.forEach((edge) => {
          const branchId = edge.from.split('.')[1];
          if (!branchesIds.includes(branchId)) {
            errors.push({
              code: 'invalid-edge',
              category: 'edge',
              nodeType: 'branch',
              message: `Branch-condition edge "${edge.from}" references branch id "${branchId}" which does not exist in branch node "${node.id}"`,
            });
          }
        });

        branchesIds.forEach((branchId) => {
          const hasConditionEdge = conditionEdges.some(
            (e) => e.from === `${node.id}.${branchId}`,
          );
          if (!hasConditionEdge) {
            errors.push({
              code: 'unrouted-branch',
              category: 'branch',
              nodeType: 'branch',
              message: `Branch "${node.id}" has branch "${branchId}" with no corresponding branch-condition edge`,
            });
          }
        });

        break;
      }
    }
  });

  edges.forEach((edge) => {
    const [nodeId] = edge.from.split('.');
    const node = nodesMap.get(nodeId);
    const requiredType = REQUIRED_SOURCE_TYPE[edge.type];
    if (node && requiredType && node.type !== requiredType) {
      errors.push({
        code: 'invalid-edge',
        category: 'edge',
        nodeType: node.type,
        message: `Edge of type "${edge.type}" has source "${edge.from}" which is a node of type "${node.type}", but it must source from a node of type "${requiredType}"`,
      });
    }
  });

  return errors;
}
