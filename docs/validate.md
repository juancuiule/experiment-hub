# Experiment Config Validation

Documents what `validateExperiment` checks, why each check matters, and what error code it emits. Checks are grouped by concern and ordered from broadest to most specific.

---

## 0. Config shape

`validateExperiment` is the publish gate, so its input is untyped JSON. Before any other check it parses the config against the model in `experiment-validation/shape.ts`: every node, edge, screen, component, condition and formula must have the fields its TypeScript type requires, with the right primitive types and a known `type` / `template` discriminator. The other checks run only when the shape parses, so they never see (or crash on) a malformed config. A compile-time check in `shape.ts` keeps every typed `ExperimentFlow` accepted by the schema.

- **Code:** `invalid-shape`
- **Why:** A branch without `branches` or a radio without `options` used to crash the validator (`VALIDATOR_CRASH` at publish) or pass and break at render. The message names the path, e.g. `nodes[3].props.branches: Invalid input: expected array, received undefined`.
- **Note:** Unknown keys are ignored, as the runtime ignores them. Reference strings are plain strings here; their prefixes and targets are checked in context by sections 5 and 6. A lookup `when` may be a numeric string because the runtime coerces it with `Number()`.

---

## 1. Node identity

### 1.1 Unique node IDs

Every node in `nodes[]` must have a unique `id`.

- **Code:** `duplicate-node-id`
- **Why:** The flow engine looks up nodes by ID. A duplicate means one node silently shadows the other; edges that reference the shadowed ID route to the wrong node.

### 1.2 At least one start node

`nodes[]` must contain at least one node with `type: "start"`.

- **Code:** `missing-start`
- **Why:** `traverse` with an `"initial"` state and no `startName` searches for a start node. Zero means the flow can never start. Multiple start nodes are intentionally valid: they support multi-entry-point experiments where the active start node is selected at runtime (e.g. based on URL parameters).
- **Note:** The `multiple-start` error code does not exist. Two or more start nodes is a valid configuration, as long as each one can be selected (1.3).

### 1.3 Every start node must be selectable

`selectStartNode` picks the first start whose `param.key` is in the query string and whose `param.value` matches it (an empty `value` matches any value for that key). With no match, the run falls back to the first start node in `nodes[]`.

- **Code:** `unreachable-start`
- **Why:** A start that no query can select never runs, and participants meant for it silently land on another entry point. This happens to a start whose param repeats an earlier start's param, to a start after an empty-value (wildcard) start on the same key, and to any start without a param that is not the first start node.

---

## 2. Edge endpoints

### 2.1 Edge source node exists

The node ID extracted from `edge.from` (stripping `.branchId` / `.forkId` suffixes) must exist in `nodes[]`.

- **Code:** `unknown-node`
- **Why:** Every edge lookup in the flow engine assumes both endpoints are valid nodes. An unknown source silently drops the edge from routing.

### 2.2 Edge target node exists

`edge.to` must exist in `nodes[]`.

- **Code:** `unknown-node`
- **Why:** Same as above — following an edge to a non-existent node throws at runtime or produces an `undefined` node silently treated as the end of the flow.

---

## 3. Node-to-edge wiring

Each node type requires specific outgoing edge types to function. The flow engine throws or silently terminates when these are missing.

A `screen`, `checkpoint`, `compute`, `data`, `path` or `loop` node with no outgoing `sequential` edge ends the chain it was entered in. Inside a path child or a loop template that is legitimate: the child or iteration is finished and the container moves on. At the top level it ends the run. So the validator requires a `sequential` edge out of these nodes only where a top-level chain reaches them. Chains follow `sequential`, `branch-condition`, `branch-default` and `fork-edge` edges and stay in the container they started in, so the last node of a chain such as `first → branch → armA | armB → last` inside a loop template needs no edge out. A node that a top-level chain also reaches still needs one, and so does a node no chain reaches (it is reported as unreachable too).

### 3.1 `start` — must have exactly one `sequential` edge out

`flow.ts:traverseInNode` throws `"Start node must have a next node"` when there is no sequential edge.

- **Code:** `missing-edge`

### 3.2 `checkpoint` — must have at most one `sequential` edge out

A checkpoint with no sequential edge is treated as the terminal node and transitions to `{ type: "end" }`. This is valid (e.g. a final checkpoint). Multiple sequential edges would be ambiguous — only the first found is used.

- No error for zero sequential edges (valid terminal).
- **Code:** `ambiguous-edge` if more than one sequential edge exists from the same checkpoint.

### 3.3 `branch` — must have exactly one `branch-default` edge

`getDefaultBranchNode` returns `null` when there is no `branch-default` edge. `traverseInNode` then throws `"Branch node must have a next node for the winning branch"` whenever all conditions evaluate to false.

- **Code:** `missing-edge`

### 3.4 `branch` — each branch ID in `props.branches` must have a matching `branch-condition` edge

`from` on a `branch-condition` edge is `"nodeId.branchId"`. If a branch ID in `props.branches` has no corresponding edge, that branch condition can never route anywhere — it will silently fall through to the default on every traversal.

- **Code:** `unrouted-branch`

### 3.5 `branch-condition` edge — the branch ID must exist in the node's `props.branches`

A `branch-condition` edge whose `from` is `"nodeId.branchId"` where `branchId` is not in the branch node's `props.branches` array is dead — it can never be selected because no condition evaluates it.

- **Code:** `invalid-edge`

### 3.6 `fork` — must have at least two `fork-edge`s out, one per fork ID in `props.forks`

A fork with a single arm is semantically meaningless — the outcome is deterministic. Two rules apply independently:

1. The fork node must have **at least two** `fork-edge`s total.
2. Each fork ID in `props.forks` must have **exactly one** corresponding `fork-edge`.

`getForkEdgeNode` returns `null` when there is no edge for the selected fork. `traverseInNode` then throws `"Fork node must have a next node for the winning fork"`.

- **Code:** `missing-edge` if any fork ID has no corresponding `fork-edge`, or if the total number of fork-edges is fewer than two.
- **Code:** `invalid-edge` if a `fork-edge` references a fork ID not in `props.forks`.

### 3.7 `path` — must have at least one `path-contains` edge

`getChildNodes` returns `null` for a path with no children. `initialState` throws `"Path node must have child nodes"`.

- **Code:** `missing-edge`

### 3.7a `path` — must have exactly one `sequential` exit edge

After all child nodes are visited, the flow engine follows the sequential edge out of the path node to continue the flow. A path with no sequential exit edge has no way to continue after the path completes.

- **Code:** `missing-edge` if the path node has no outgoing `sequential` edge.
- **Code:** `ambiguous-edge` if the path node has more than one outgoing `sequential` edge.

### 3.8 `path-contains` edge — `from` must reference a `path` node

A `path-contains` edge whose source is not a path node would orphan a screen (it would never appear in any path's child list, since the flow engine filters by `isPathEdge` and the source node ID).

- **Code:** `invalid-edge`

### 3.9 `loop` — must have exactly one `loop-template` edge

`getTemplateNode` uses `.find()` and silently ignores any duplicate. `initialState` throws `"Loop node must have a template node"` when there are zero.

- **Code:** `missing-edge` for zero.
- **Code:** `duplicate-edge` for more than one.

### 3.10 `loop-template` edge — `from` must reference a `loop` node

- **Code:** `invalid-edge`

### 3.11 `data` — must have a `sequential` edge out where a top-level chain reaches it

A `data` node with no next node ends the run when a top-level chain reaches it, the same as a screen or compute node. Inside a path child or a loop template it may end the chain (see above).

- **Code:** `missing-edge`

### 3.12 `fork` — weights must be positive finite numbers

`selectForkByWeight` draws against the sum of all weights. A zero or negative weight distorts every arm's probability, and a `NaN` weight makes the draw always fall through to the last fork. Omit `weight` for the default of 1.

- **Code:** `invalid-fork-weight`

---

## 4. Screen definitions

### 4.1 Every screen node must have a matching screen definition

Every node with `type: "screen"` has `props.slug`. A screen definition with that slug must exist in `flow.screens`.

- **Code:** `missing-screen`
- **Why:** The renderer looks up the screen definition by slug. A missing definition means the screen renders nothing and submitting the form writes no data.

### 4.2 Screen slugs must be unique

Two screen definitions with the same `slug` means one is never reachable — all screen node lookups return the first match.

- **Code:** `duplicate-screen`

### 4.3 Every screen definition must be referenced by at least one screen node

A screen definition that no node references is dead configuration — dead data accumulates and makes the config harder to maintain.

- **Code:** `unreferenced-screen`
- **Severity:** Warning (does not break the flow, just clutters config).

### 4.4 Response fields on one screen must have distinct dataKeys

A screen submits each response field under its `dataKey`. Two fields with the same key that can render together write the same slot, and the later one silently wins. Static `for-each` iterations are expanded with their resolved keys, so a for-each body whose `dataKey` does not use `{{#id.value}}` or `{{#id.index}}` collides with itself.

- **Code:** `duplicate-data-key`
- **Note:** Fields on the `then` and `else` arms of one `conditional` never render together and may share a key. Button payloads are not counted: a payload writes only when its button is clicked, and overriding a field that way is a deliberate pattern (a "skip" button that clears the answer).

### 4.4a Response fields inside a dynamic `for-each` must name the iteration

A `dynamic` for-each renders its component once per item of a list that is only known at runtime, so the validator cannot expand it. A response field anywhere inside it (in a `group`, a `conditional` or a nested static for-each) whose `dataKey` does not contain `{{#id.…}}` for that for-each writes the same key on every item, and the last item silently overwrites the others. Use `{{#id.index}}` or `{{#id.value}}` in the `dataKey`.

- **Code:** `foreach-data-key-overwrite`
- **Note:** Button payloads are not counted, for the reason given in 4.4.

### 4.5 Response component props

Each response template has its own prop rules, kept as a registry keyed by template in `check-component-props.ts`.

- **Code:** `invalid-range` (error). `min` is greater than `max` on a `numeric-input` or `checkboxes`, or `minLength` is greater than `maxLength` on a `text-input` / `text-area`: no answer can satisfy both. A `slider` or `range-slider` needs `min < max` (defaults 0 and 100): the thumb position divides by `max - min`.
- **Code:** `default-out-of-range` (warning). A `slider`, `range-slider` or `numeric-input` `defaultValue` lies outside `min`–`max`. It still runs, but the thumb renders off the track or the pre-filled value fails validation.
- **Code:** `invalid-pattern` (error). A `pattern.value` is not a valid regular expression. `buildFieldSchema` compiles it with `new RegExp` when the screen renders, so it throws there.
- **Code:** `min-selection-exceeds-options` (error). A `checkboxes` `min` is larger than its number of options (inline or a named shared set), so the screen can never be submitted.
- **Code:** `max-selection-exceeds-options` (warning). A `checkboxes` `max` is larger than its number of options. It never binds, which usually means the options or the bound are out of date.
- **Code:** `empty-options` (error). An inline option list, or a shared option set in `ExperimentFlow.options`, is empty. The question has nothing to choose, and a required one blocks the run.
- **Code:** `duplicate-option-value` (error). An inline option list (including `likert-scale`) or a shared option set has two options with the same `value`. The recorded answer cannot tell them apart.

---

## 5. `$$` reference availability

Walk the flow graph forward from the start node, tracking the set of data paths guaranteed to be written at each point. A data path is a dot-joined string matching how the runtime nests screen data:

- Top-level screen `"welcome"` with `dataKey: "name"` → `"welcome.name"`
- Screen inside path `"path-profile"` → `"path-profile.demographics.age"`
- Loop template screens are walked for `@`-ref validation only — their data is keyed by the runtime value, which is unknown statically, so they are not added to the available set.
- Branches are conservative: each branch target is walked in isolation. Data written by only one branch is not guaranteed to be available after the branch join.

### 5.1 `$$` token in a component label or content must be available

If a `$$path.to.value` token appears in any interpolated text prop (`label`, `content`, `text`, `url`, `alt`, `placeholder`, `minLabel`, `maxLabel`, `dataKey`, `errorMessage`, `labelTooltip`, accordion `title` and `body`, and option `label` and `tooltip`, including the options of a named shared set), the path `path.to.value` must be in the available set at that point in the walk. The same applies to an `options` prop that is a data reference (`$$…`, `@…`, `$…`) or a `{ source, labelKey }` object's `source`.

- **Code:** `unavailable-reference`

### 5.1a A dynamic loop `dataKey` and a formula input must be available

A dynamic loop's `dataKey` and a formula's `inputs` / `input` (and a `sample` formula's `n` when it is a reference) are read with `getValue()` where the node runs, so the same availability rules apply. Both accept `$$` data and `@` loop items (`@outer.value.items`); a formula input also accepts `$` for an earlier output of its compute node. `getValue()` interpolates nested `{{ }}` tokens before it resolves the reference, so `$$outer.{{@outer.value.id}}.pick.items` reads what an earlier node wrote in the same `outer` iteration. Only its inner references (`@outer.value.id`) are checked, the same way as condition `dataKey`s and component text. A string that is no reference at all is reported.

- **Code:** `unavailable-reference`, or `invalid-reference` for an `@` id that is not an enclosing loop

### 5.2 `@` token in a component label or content must be inside a loop template

An `@value` or `@index` token is only valid when the screen is a direct or indirect child of a loop node. Using it outside a loop means `context.currentItem` is `undefined` at runtime.

- **Code:** `invalid-reference`

### 5.3 `$`-prefixed formula input in a compute node must name an earlier output

Inside a compute node, `$name` in a formula input refers to an output of the same node declared **before** the current computation. A reference to an output declared later, or to a name that is never declared in the node, is rejected. Use `$$nodeId.outputKey` to reference outputs from a different compute node.

- **Code:** `unknown-compute-output-reference`

### 5.4 `randomized` for-each must not use a `$`-prefixed `dataKey`

A `for-each` component with `randomized: true` is shuffled once at screen entry, before render. A `dynamic` for-each whose `dataKey` uses the `$` prefix references live form state, which only exists inside React at render time — there is no stable list to shuffle at enter-step time. The `$$`, `@`, and `#` prefixes (and any `static` for-each) are resolvable at enter-step time and are supported.

- **Code:** `invalid-randomized-foreach`

### 5.5 `@` and `#` references must name a member the iteration exposes

A loop exposes `@loopId.value` (at any depth, e.g. `@loopId.value.name`) and `@loopId.index`. A static loop's items are known, so a property path into its value (`@loopId.value.name`, `@loopId.value.meta.tag`) must be one that at least one item has; a string item has no properties. A dynamic loop's items are only known at runtime, so any path is accepted. A for-each component exposes `#id.value` and `#id.index` the same way. Inside a `loop-aggregate`, `@loopId` also exposes the responses the loop's template collected, e.g. `@loopId.trial.answer`. Inside a `count` formula's `where`, `@current` is the input under test.

- **Code:** `invalid-iteration-reference`
- **Why:** Any other member resolves to `undefined` at runtime: a label renders empty and a condition never matches.

### 5.6 A compute node cannot read its own outputs through `$$`

A compute node writes its outputs into `context.data` only after every computation has run. A `$$computeId.output` reference inside the same node is `undefined` at runtime. Use `$output` to read an output declared earlier in the node.

- **Code:** `unavailable-reference`

### 5.7 Bare `$$` tokens in prose

A `$$key` that is not wrapped in `{{ }}` is never interpolated and leaks to the participant verbatim. Wrapped tokens are removed before the scan, so a bare token next to a wrapped one (`"Hi {{$$a.b}}, $$c.d"`) is still reported.

- **Code:** `unwrapped-token`

### 5.8 `loop-aggregate` and `collect-loop` must follow their loop

Both formulas read `context.data` at the compute node's own data path, under the loop id, and iterate the loop's published order.

- **Code:** `loop-not-completed`. The loop is not guaranteed to have run before the compute node (it runs later, or only on one branch arm).
- **Code:** `loop-level-mismatch`. The loop ran at a different path level (for example inside a path the compute node is outside of), so its data is not under the compute node's data path.
- **Code:** `unknown-loop-screen`. A `collect-loop` `screen` is not a screen slug or node id the loop template writes at the top of each iteration, so the collected object is always empty.

### 5.9 An options `labelKey` must have dictionary entries

An options source `{ source, labelKey }` renders each value `v` as `[[labelKey.v]]`. At least one dictionary key of the form `labelKey.<segment>` must exist, as for a dynamic `[[ ]]` key.

- **Code:** `unknown-dictionary-key`

---

## 6. Condition checks

Conditions are evaluated in branch arms (`props.branches[].config`), `conditional` components (`props.if`), and the `count` (`where`), `conditional` (`condition`) and `loop-aggregate` (`where`) formulas. Their references are subject to the same availability rules as component labels, in the scope where each is evaluated: a `conditional` component sees its own screen's fields through `$`, and a formula sees the compute node's earlier outputs through `$`. A `dataKey` or `value` with a nested token (`$field-{{#fe.value}}`) is resolved at runtime, so only its inner references are checked.

### 6.1 Condition `dataKey` must be available when the branch is evaluated

Walk to the branch node and check whether the condition's data path is in the available set.

- **Code:** `unavailable-reference`

### 6.2 Condition `dataKey` starting with `@` is only valid inside a loop

Same rule as component references — `@`-keyed conditions only make sense inside a loop template subgraph.

- **Code:** `invalid-reference`

### 6.3 `and` / `or` conditions must have children

An empty `and` is always true and an empty `or` always false, wherever the condition is evaluated.

- **Code:** `condition-empty`

---

## 7. Graph structure

### 7.1 No cycles in the flow graph

The flow graph (all edge types combined) must be acyclic. A cycle — for example, a sequential edge from node B back to node A — causes the reference walker to recurse infinitely and crash the server component.

- **Code:** `cyclic-flow`
- **Why:** The flow engine assumes a DAG. A cycle makes data availability undefined and prevents the flow from ever reaching an `end` node.

### 7.2 Every node must be reachable from a start node

Every node (other than `start` nodes themselves) must be reachable by following any sequence of edges from at least one `start` node. An unreachable node is dead configuration that can never execute.

- **Code:** `unreachable-node`
- **Why:** Dead nodes accumulate silently, make the config harder to maintain, and can mislead about what the flow actually does.

---

## 8. Data written twice in one run

Screens, compute nodes and data nodes write into `context.data` under their slug or id, nested by the path and loop data path, with `deepMerge` (`flow/context.ts`): keys under one name merge, but a key written again replaces the earlier value. The reference walk knows which keys are guaranteed to be written before each node, so it compares each node's keys with them.

### 8.1 No key may be written twice

- **Code:** `data-overwrite`
- **Why:** The earlier value is lost without any signal. This covers two screen nodes with the same slug at the same level, a compute output or data key that lands on a screen field, children of a randomized path that write the same keys, and static loop values that resolve to the same iteration key (e.g. `values: ['a', 'a']`).
- **Note:** Writers on mutually exclusive branch or fork arms never both run, so they may share keys.

### 8.2 Nodes should not share a namespace

- **Code:** `data-namespace-collision`
- **Severity:** Warning. A node writes under a name another node already wrote to (e.g. a compute node whose id equals a screen slug) without overlapping keys. Nothing is lost, but the two nodes' data is mixed in one object of the export.

---

## Error code summary

| Code                    | Description                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| `duplicate-node-id`     | Two nodes share the same `id`                                                             |
| `missing-start`         | No start node in the flow                                                                 |
| `missing-end`           | No end node in the flow                                                                   |
| `empty-branch`          | A branch node has no `branches` defined                                                   |
| `empty-fork`            | A fork node has no `forks` defined                                                        |
| `duplicate-branch-id`   | A branch node has two branches with the same `id`                                         |
| `duplicate-fork-id`     | A fork node has two forks with the same `id`                                              |
| `condition-empty`       | An `and`/`or` condition (branch, conditional component or formula) has an empty `conditions` array |
| `duplicate-output-key`  | A compute node has two computations with the same `outputKey`                             |
| `duplicate-lookup-key`  | A lookup formula has two table entries with the same `when` value (after numeric coercion)|
| `invalid-sample-size`   | A sample formula has `n ≤ 0` or `n` is not an integer                                    |
| `invalid-split-size`    | A split formula has `n` ≤ 0 or not an integer                                             |
| `split-bins-exceed-items` | A split formula with `mode: 'into'` has `n` exceeding the length of an inline (static) input list |
| `loop-item-key-missing` | A static loop sets `itemKey` but an object value is missing that property                 |
| `unknown-node`          | An edge references a node ID that does not exist; or a `loop-aggregate` `loopId` does not resolve to a loop node |
| `missing-edge`          | A node is missing a required outgoing edge                                                |
| `duplicate-edge`        | A node has more than one edge where exactly one is required (e.g. loop-template)          |
| `ambiguous-edge`        | A node has multiple edges where at most one is expected (e.g. sequential from checkpoint, sequential exit from path) |
| `invalid-edge`          | An edge references a branch/fork ID that does not exist on the node                       |
| `unrouted-branch`       | A branch ID in `props.branches` has no corresponding `branch-condition` edge              |
| `unrouted-fork`         | A fork ID in `props.forks` has no corresponding `fork-edge`                               |
| `missing-screen`        | A screen node references a slug with no screen definition                                 |
| `duplicate-screen`      | Two screen definitions share the same slug                                                |
| `unreferenced-screen`   | A screen definition is not referenced by any screen node                                  |
| `unavailable-reference`   | A `$$` token references data not guaranteed to be written at that point |
| `unknown-compute-output-reference` | A `$name` formula input in a compute node does not match any output declared earlier in that node |
| `invalid-reference`       | An `@` token is used outside a loop context                                             |
| `unknown-shared-options`  | A `%name` options reference has no matching entry in `ExperimentFlow.options`           |
| `unwrapped-token`         | A `$$key` token appears without `{{ }}` wrapping and will not be interpolated at runtime |
| `cyclic-flow`             | A node is part of a cycle in the flow graph                                             |
| `unreachable-node`        | A node is not reachable from any start node                                             |
| `invalid-randomized-foreach` | A `for-each` sets `randomized: true` with a `$`-prefixed (live form state) `dataKey`, which cannot be shuffled at screen entry |
| `unknown-dictionary-key`  | A `[[key]]` dictionary reference (in a component prop or nested in a message) is defined in no locale of `ExperimentFlow.dictionary` |
| `dictionary-locale-mismatch` | A dictionary key exists in some locales but not others (warning); the active locale would fall back or render literal |
| `unknown-default-locale`  | `ExperimentFlow.defaultLocale` is set but is not a key of `ExperimentFlow.dictionary` |
| `dictionary-key-collision` | Within one locale, a flat dotted key and a nested path produce the same dotted key (e.g. `"a.b"` and `a: { b }`), which would resolve last-wins |
| `invalid-shape`           | The config does not match the model: a missing or mistyped field, or an unknown node type, edge type or component template |
| `unreachable-start`       | A start node can never be selected by `selectStartNode`                                 |
| `invalid-fork-weight`     | A fork weight is zero, negative or not a finite number                                  |
| `duplicate-data-key`      | Two response fields that can render together on one screen share a `dataKey`             |
| `foreach-data-key-overwrite` | A response field inside a dynamic `for-each` has a `dataKey` without `{{#id.…}}` for it, so every item writes the same key |
| `invalid-range`           | A response component's lower bound exceeds its upper bound (or a slider's `min` equals its `max`) |
| `default-out-of-range`    | A `slider`, `range-slider` or `numeric-input` `defaultValue` lies outside its range (warning) |
| `invalid-pattern`         | A text field `pattern` is not a valid regular expression                                |
| `min-selection-exceeds-options` | A `checkboxes` `min` is larger than its number of options                         |
| `max-selection-exceeds-options` | A `checkboxes` `max` is larger than its number of options (warning)               |
| `empty-options`           | An inline option list or a shared option set is empty                                   |
| `duplicate-option-value`  | An option list or shared option set has two options with the same `value`               |
| `invalid-iteration-reference` | An `@` or `#` reference names a member other than `value` / `index` (or, in a `loop-aggregate`, a field the loop template collected), or an `@loopId.value.<prop>` path that no item of the static loop has |
| `loop-not-completed`      | A `loop-aggregate` / `collect-loop` reads a loop that is not guaranteed to have run before it |
| `loop-level-mismatch`     | A `loop-aggregate` / `collect-loop` runs at a different path level than its loop          |
| `unknown-loop-screen`     | A `collect-loop` `screen` is not written by the loop template                            |
| `data-overwrite`          | A node writes a data key an earlier node in the same run already wrote                   |
| `data-namespace-collision` | A node writes under a name another node already writes to, without overlapping keys (warning) |
