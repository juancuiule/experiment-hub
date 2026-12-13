# Nodes

key files: `packages/engine/nodes.ts`, `packages/engine/flow/traverse.ts`

Nodes are the fundamental building blocks of an experiment flow. There are a series of node types that can be used to create a flow, and each node type has a specific function. They are connected to each other through edges, which define the flow of the experiment.

All nodes have an id:string and a type:string. The id is a unique identifier for the node, and the type is the type of node it is.

The available types of nodes are:

- `start`
- `checkpoint`
- `screen`
- `branch`
- `path`
- `fork`
- `loop`
- `compute`
- `data`
- `end`

Each of those nodes has a specific configuration or series of props.

## Start Node

The `start` node is the entry point of the experiment flow. It is the first node that is executed when the experiment is run. Most experiments will have only one start node, but it is possible to have multiple start nodes if needed to create multiple entry points for the experiment based on url parameters.

To have multiple start nodes one should use the props with `name` and `param` (the url parameter `key` and `value` that determine which start node to use). `param` is an object with the keys `key` and `value`. `name` is required by the type but the engine never reads it; it is only a label for the author.

`selectStartNode` picks the first start node whose `param.key` is in the query string and whose `param.value` equals the query value (an empty `value` matches any value for that key). With no match it falls back to the first start node in `nodes`. A start node without `props` is never matched by a query.

When the run enters the start node it records the **start group** as `context.start.group`. The group is `"<param.key>=<param.value>"` of the selected start node (for example `"condition=A"`), or `"default"` when the start node has no `props`. It is not `props.name`. The fallback start node records its own group even when the query did not match it.

## Checkpoint Node

The `checkpoint` node is used to save the state of the experiment at a specific point in time. This can be useful to ensure that if a participant leaves the experiment we've already collected some data until that point. It has a `name` prop that is used to identify the checkpoint.

Each visit writes one row per `(run_id, seq)` in the backend — a retry of the same visit replaces the stored snapshot. See `CONTEXT.md` ("Persistence — the backend") for run registration, `seq` ordinals, and dedupe semantics.

## Screen Node

The `screen` node is used to display a screen to the participant. It has a `slug` prop that is used to identify the screen to be displayed. The `slug` should correspond to a screen that has been defined in the experiment.

Each screen consists of a series of components that are rendered in a specific order. The components can be anything from text, images, videos, or interactive elements like buttons or sliders.

## Branch Node

The `branch` node is used to create a branching point in the experiment flow. It has a `name` prop that is used to identify the branch, a `description` prop that is used to provide a description of the branch, and a `branches` props that is an array of objects that define the different branches that can be taken from this point.

Each branch object has an `id` and a `name` prop that is used to identify the branch, an optional `description` prop that is used to provide a description of the branch, and a `config` prop that is used to configure under which condition the branch should be taken.

The `config` prop accepts the full composable `Condition` type — the same type used by the `conditional` component. This means it supports `SimpleCondition` (`{ type: "simple", operator, dataKey, value }`) as well as compound types: `{ type: "and", conditions: [...] }`, `{ type: "or", conditions: [...] }`, and `{ type: "not", condition: ... }`. The `dataKey` in a simple condition accepts `$$`, `@`, or `$` prefixed references. The `value` can be a literal or a reference too: a string that starts with `$$`, `@`, `$`, or `#` is resolved against the run's data before comparing (`{ dataKey: "$$quiz.guess", operator: "eq", value: "$$quiz.answer" }` compares the two answers), and `{{ }}` tokens inside the `dataKey` are interpolated first. See ConditionConfig Operators in the [Components](./components.md) section for the full operator list.

If there are multiple branch conditions that are true at the same time, the branch node takes the first one in the node's `props.branches` array. The order of the `branch-condition` edges does not matter. When no condition is true, the `branch-default` edge is taken. The branch taken is recorded in `context.branches[branchNodeId]` (`"default"` for the default edge).

Each `props.branches` entry needs its own `branch-condition` edge from `<branchNodeId>.<branchId>`. If a condition wins but its edge is missing, the run throws `Branch node must have a next node for the winning branch`; the validator reports this as `unrouted-branch`.

Branch reconvergence is not required, many branches can lead to different or same nodes but it is not the responsibility of the branch to check that. The connected nodes will determine the flow after the branch node, not the branch node itself.

## Path Node

The `path` node is used to create a path in the experiment flow. It has a `name` prop that is used to identify the path, a `description` prop that is used to provide a description of the path, a `randomized` prop that is used to determine if the path should be randomized or not, and a `stepper` props that allows to configure and optional stepper to be shown at the top of the screen to indicate the progress of the participant in that path.

The only required props is the `name` prop. The stepper configuration is an object with the `StepperConfig` type that has two properties: `label?` and `style`. The `label` property is a string that defines the label to be shown in the stepper, and the `style` property is a string that defines the style of the stepper (e.g. `continuous` or `dashed`). In the label prop `{index}` will be replaced by the current step index, and `{total}` will be replaced by the total number of steps in that path.

A path's steps are the screens the participant sees inside it, at any depth: the screens of a branch or fork arm, every iteration of a loop child, and the screens of a nested path all count, one step each. The total is recounted after every screen from the data collected so far, so it can change mid-path once a branch's condition data or a dynamic loop's items are known. It never drops below the current step, so the stepper never shows more than 100%.

> **Note:** The `{index}` / `{total}` substitution syntax in stepper labels is an accidental divergence from the `{{ }}` double-brace syntax used by answer piping. These will be unified in a future cleanup — stepper labels will use `{{index}}` and `{{total}}` instead.

## Fork Node

The `fork` node is used to create a fork in the experiment flow. It has a `name` prop that is used to identify the fork, a `description` prop that is used to provide a description of the fork, and a `forks` props that is an array of objects that define the different paths that can be taken from this point. Each fork object is of type `Fork`.

The `Fork` type has an `id` and a `name` prop that is used to identify the fork, an optional `description` prop that is used to provide a description of the fork, and a `weight` prop that is used to determine the probability of that fork being taken. To determine the fork to be taken we should sum the weights of all the forks and then generate a random number based on that distribution.

A fork without a `weight` counts as weight 1. The fork taken is recorded in `context.forks[forkNodeId]`.

Fork nodes must not have sequential edges (the validator reports `invalid-edge`), since the flow after a fork node is determined by its fork edges.

## Loop Node

The `loop` node is used to create a loop in the experiment flow. It can be one of two types: `static` or `dynamic`.

The `static` loop node has a `values` prop (`(string | Record<string, unknown>)[]`) that is used to define the different values that will be iterated over in the loop. Values may be plain strings or objects.

The `dynamic` loop node has a `dataKey` prop (must be `$$`-prefixed, e.g. `$$screenSlug.myList`) that references an array collected earlier in the experiment (e.g. via a `sample` formula). Each element of that array becomes one loop iteration value, and elements may be strings or objects.

Both types of loop have a `stepper?` prop that allows to configure an optional stepper to be shown at the top of the screen to indicate the progress of the participant in that loop. This stepper is exactly the same as the one used in the `path` node, with the same `StepperConfig` type.

Both types also accept an optional `randomized?` (boolean) prop. When `true`, the values are shuffled once at the moment the loop is first entered, producing a presentation order that is stable across all iterations of that run (it is not re-shuffled per iteration). For `dynamic` loops the values are resolved from context first, then shuffled. The resulting order is written to `context.loops[loopId].order`. When `randomized` is omitted or `false`, the loop iterates in its defined/resolved order. This mirrors the `randomized` flag on the `path` node.

### `itemKey` — iteration key for object values

Both loop types also accept an optional `itemKey?: string` prop. By default an object-valued iteration is keyed by its 1-based index, so its data lands at `context.data.<loopId>["1"]`, `["2"]`, etc. Setting `itemKey` to a property name keys each object iteration by `String(item[itemKey])` instead — e.g. with `itemKey: "id"` and items `[{ id: "cat" }, { id: "dog" }]`, data lands at `context.data.<loopId>.cat` and `context.data.<loopId>.dog`.

- `itemKey` is a **no-op for plain-string values** — the string itself is used as the key, as before.
- `context.loops[loopId].order` stores the resolved **key strings** (`["cat", "dog"]` above; the string values themselves for string loops). This lives outside `context.data`, so it is not reachable with a `$$` reference: `$$` reads only `context.data`. The `loop-aggregate` and `collect-loop` formulas read it for you.
- `@loopId.value` still exposes the **full object** during iteration — `itemKey` only affects the data-path key.
- For `static` loops, every object value must contain the `itemKey` property; a missing property is caught by `validateExperiment()` (error code `loop-item-key-missing`).
- For `dynamic` loops, a missing property at runtime **silently falls back** to the 1-based index for that iteration.

A `loop-aggregate` formula reads `context.loops[loopId].order` directly to find each iteration's data, so it works against `itemKey`'d loops with no extra configuration — there are no iteration keys to reconstruct or keep in sync.

### `split` formula — paginate a list across loop screens

A compute `split` formula chops a list into bins so a dynamic loop can present a long questionnaire across several screens (one bin per screen). Its output — an **array of bins** (each bin an array of the original items) — is stored under the compute node id (for example, `data.pages.bins`) and read by a dynamic loop via a reference such as `$$pages.bins`.

```ts
{ outputKey: 'bins', formula: { type: 'split', input: '$$intro.questions', mode: 'size', n: 5 } }
```

- `input` is a `$$`/`$` reference to a context array, or an inline array — same shape as `sample`.
- `mode` selects how `n` is interpreted; `n` is always a positive integer.
- **`mode: 'size'`** — bins of `n` items; the final bin holds the remainder (10 items, `n: 3` → `[3,3,3,1]`).
- **`mode: 'into'`** — exactly `n` bins; each bin gets `floor(len/n)` items and the remainder is spread one item each over the **trailing bins** (10 items, `n: 3` → `[3,3,4]`; 11 items, `n: 3` → `[3,4,4]`). When `n` exceeds the item count at runtime, empty bins are dropped (`n: 3` over 2 items → `[[a],[b]]`); the inline-array overflow case is rejected by `validateExperiment()` (`split-bins-exceed-items`).
- Order is preserved — compose a `sample` formula upstream to randomize first.
- Non-positive / non-integer `n` is caught by validation (`invalid-split-size`).

A non-array `input` (e.g. an unresolved reference) yields `[]`, so the dynamic loop is skipped rather than crashing.

**Rendering a bin's items** — inside the loop, the current bin is the loop item, referenced as `@loopId.value`. Use a `forEach` control with `dataKey: '@loopId.value'` to render one input per question in that bin.

### `collect-loop` formula — flatten a loop's answers for scoring

When a questionnaire is paginated across loop screens (e.g. via `split`), each answer lands at `data.<loopId>.<iterKey>.<screenSlug>.<field>`, and with a `randomized` loop you can't know statically which iteration holds which field. A compute `collect-loop` formula merges every iteration's responses into one flat object so the answers become addressable by field name:

```ts
{ outputKey: 'ans', formula: { type: 'collect-loop', loopId: 'loops', screen: 'questions' } }
// -> ans = { 'question-1': 3, 'question-2': 5, ... }
```

- `loopId` — the loop whose iterations are flattened (validated to be a loop node).
- `screen?` — scope to a screen slug (→ flat field map). Omit to merge each iteration's whole data object (keeps the screen-slug level).
- On a key collision the last iteration wins; a `split`-paginated questionnaire never collides (each field is in exactly one iteration).

The result is read **from a later node** via `$$<computeId>.<outputKey>.<field>` — e.g. category sums:

```ts
{ outputKey: 'extraversion',
  formula: { type: 'sum', inputs: ['$$collect.ans.question-1', '$$collect.ans.question-6', /* ... */ ] } }
```

Read the flattened object from a separate downstream node: a compute node's own outputs aren't in `context.data` until all its computations have run, so `$$<computeId>.…` can't reach it within the same node, and a dotted `$ans.question-1` input is not resolved by the numeric formulas (see Compute Node).

## Compute Node

The `compute` node derives values from data collected earlier in the run. It has a `name` prop, an optional `description` prop, and a `computations` prop — an array of `Computation` objects, each `{ outputKey, formula }`. Each computation evaluates its `formula` and stores the result under `outputKey`, reachable downstream as `$$<computeId>.<outputKey>`.

The available formula types are `sum`, `mean`, `min`, `max`, `count`, `conditional`, `lookup`, `sample`, `split`, `loop-aggregate`, and `collect-loop`. The `split` and `collect-loop` formulas are documented under the loop node above, since their main use is paginating and recombining loop questionnaires.

The `condition` of a `conditional` formula and the `where` of a `count` formula resolve reference values the same way branch conditions do: a `value` starting with `$$`, `@`, `$`, or `#` is read from the run's data before comparing.

Computations run in array order, and a later computation can read an earlier output of the same node as `$outputKey` (see [Data Keys](./data-keys.md#inside-compute-formulas)). The validator rejects a `$name` that is not declared earlier in the node (`unknown-compute-output-reference`). In the numeric formulas (`sum`, `mean`, `min`, `max`, `count`, `lookup`, `sample`, `split`) `$name` matches the output key exactly, so a dotted path into an object output such as `$ans.question-1` reads nothing; a `conditional` formula's `condition` does accept dotted paths.

The outputs are written to `context.data` under the node id only after every computation has run, so `$$<computeId>.<outputKey>` is not readable inside the same node. Read it from a later node. Compute nodes are auto-traversed: they render no participant UI.

## Data Node

The `data` node injects static data into the experiment context. It has a `name` prop, an optional `description` prop, and a `data` prop (`Record<string, unknown>`) whose contents are written into `context.data` under the node id — every key becoming reachable downstream as `$$<nodeId>.<key>`.

Use it for experiment configuration that belongs in context rather than inline in formulas or components — e.g. the number of stimuli to sample, fixed item lists, or scoring constants. Values may be strings, numbers, arrays, or nested objects. Auto-traversed (no participant UI).

## End Node

The `end` node terminates the run. It takes no props, renders no participant UI, and is auto-traversed.

It ends the whole run wherever it sits: at the top level, as a path child, inside a loop iteration, or at the end of a branch arm inside either. It never just finishes the enclosing path or loop. A path or loop moves on when the chain of nodes inside it runs out of nodes (a node with no outgoing sequential edge), so a screen-out branch inside a screening path can send excluded participants straight to `end`.
