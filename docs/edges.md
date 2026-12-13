# Edges

key files: `packages/engine/edges.ts`, `packages/engine/flow/graph.ts`, `packages/engine/experiment-validation/check-edge-wiring.ts`

As said before nodes are connected to each other through edges, which define the flow of the experiment. Each edge has a `type`, a `from` prop that is used to define the id of the node that is the source of the edge, and a `to` prop that is used to define the id of the node that is the target of the edge.

There are different types of edges that can be used to connect the nodes, and each type of edge has a specific function. The available types of edges are:

- `sequential`
- `branch-condition` and `branch-default`
- `path-contains`
- `loop-template`
- `fork-edge`

The `sequential` edge is used to connect two nodes in a sequential manner, meaning that the target node will be executed after the source node is executed.

The `branch-condition` edge is used to connect a branch node to the different branches that can be taken from that point. The `branch-default` edge is used to connect a branch node to the default branch that will be taken if none of the conditions for the other branches are met. The `from` prop of the `branch-condition` edge has to satisfy the `branchNodeId.branchId` format, where `branchNodeId` is the id of the branch node, and `branchId` is the id of the branch that is being connected. The source of this edge has to be a branch node. The edge says where an arm leads; which arm wins is decided by the order of `props.branches` on the node, not by the order of the edges.

The `path-contains` edge is used to connect a path node to the different nodes that are contained in that path. This edge has an extra prop called `order` that is used to define the order of the nodes in the path. The source node of this edge has to be a path node. The children are sorted by `order` (ties keep their declaration order); the order of the edges in the configuration does not matter. If the path is randomized, the sorted children are shuffled once on entry. It's a 0 index based order, so the first node in the path should have an edge with order 0, the second node should have an edge with order 1, and so on.

When a node has more than one outgoing edge of the same kind (for example two `sequential` edges), the engine follows the first one in the `edges` array. The validator reports it as `ambiguous-edge` (or `duplicate-edge` for `loop-template`).

The `loop-template` edge is used to connect a loop node to the node that serves as a template for the different iterations of the loop. The source node of this edge has to be a loop node.

The `fork-edge` is used to connect a fork node to the different paths that can be taken from that point. The `from` prop of the `fork-edge` has to satisfy the `forkNodeId.forkId` format, where `forkNodeId` is the id of the fork node, and `forkId` is the id of the fork that is being connected. The source of this edge has to be a fork node.

## Nodes - Edges Validation

There are some rules or validations that can ensure that the experiment is well formed and that it can be executed without errors. These rules are:

- Every edge should connect two existing nodes. This means that the `from` and `to` props of each edge should correspond to the id of an existing node. Only `branch-condition` and `fork-edge` edges may use a `nodeId.subId` form, and only in `from`; any other dotted `from`, or a dotted `to`, is an `invalid-edge`.
- There should be at least one start node and at least one end node.
- All the start nodes should have exactly one sequential edge to the next node.
- Every branch node should have at least one branch-condition edge, one branch-condition edge for each branch declared in `props.branches` (`unrouted-branch` otherwise), and exactly one branch-default edge connecting it to the default branch.
- Every fork node should have at least two fork-edge connecting it to different nodes, and at least one fork-edge per fork ID declared in `props.forks` (`unrouted-fork` otherwise). A fork with only one arm is semantically meaningless.
- Branch, fork and end nodes must not have sequential edges.
- Every path node should have at least one path-contains edge connecting it to a node that is contained in that path.
- Every path node should have exactly one sequential edge connecting it to the next node in the flow after the path, unless the path is itself nested inside another path or loop.
- Every loop node should have only one loop-template edge connecting it to a node that serves as a template for the different iterations of the loop.
- Every screen node should have a slug prop that corresponds to a screen that has been defined in the experiment.
- Every dataKey value used in the condition config of a branch node should correspond to a data key that is being collected in the experiment previously.
- Every dataKey value used in the dynamic loop node should correspond to a data key that is being collected in the experiment previously.
- The loop node should have a sequential edge connecting it to the next node in the flow after the loop, unless the loop is itself nested inside another path or loop.
- A `checkpoint`, `screen`, `compute` or `data` node needs a sequential edge to the next node, unless it sits inside a path or loop (directly or through branch and fork arms). The end of a top-level chain is an `end` node.
