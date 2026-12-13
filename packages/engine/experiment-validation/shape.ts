import { z } from 'zod';
import { Operator } from '../conditions';
import { ExperimentFlow } from '../types';
import { ErrorCategory, ValidationError } from './types';

// The structural model of ExperimentFlow (types.ts, nodes.ts, edges.ts,
// components/*). validateExperiment is the publish gate for untyped JSON, so
// it parses this shape first and runs the semantic checks only on configs
// that match it. Reference strings are plain strings here: their prefixes and
// targets are checked by check-references, which reports them in context.
// Unknown keys are ignored, as the runtime ignores them.

// TS `number` includes NaN and Infinity; value checks report those in context.
const num = z.custom<number>((v) => typeof v === 'number', {
  message: 'expected a number',
});
const str = z.string();
const bool = z.boolean();

const rule = <T extends z.ZodType>(value: T) =>
  z.object({ value, errorMessage: str.optional() });

// ─── Conditions ─────────────────────────────────────────────────────────────

const baseOperators = ['lt', 'lte', 'gt', 'gte', 'eq', 'neq'] as const;
const operator = z.enum([
  ...baseOperators,
  'contains',
  ...baseOperators.map((op) => `length-${op}` as const),
]);

type ConditionShape =
  | {
      type: 'simple';
      operator: Operator;
      dataKey: string;
      value: string | number | boolean;
    }
  | { type: 'and' | 'or'; conditions: ConditionShape[] }
  | { type: 'not'; condition: ConditionShape };

const Condition: z.ZodType<ConditionShape> = z.lazy(() =>
  z.discriminatedUnion('type', [
    z.object({
      type: z.literal('simple'),
      operator,
      dataKey: str,
      value: z.union([str, num, bool]),
    }),
    z.object({ type: z.enum(['and', 'or']), conditions: z.array(Condition) }),
    z.object({ type: z.literal('not'), condition: Condition }),
  ]),
);

// ─── Components ─────────────────────────────────────────────────────────────

const Option = z.object({
  label: str,
  value: str,
  anchor: z.enum(['first', 'last']).optional(),
  tooltip: str.optional(),
});
const OptionsSource = z.union([
  z.array(Option),
  str,
  z.object({ source: str, labelKey: str }),
]);
const LikertOptionsSource = z.union([
  z.array(z.object({ value: str, label: str.optional() })),
  str,
]);
const Tooltip = z.union([
  z.literal(true),
  z.object({ prefix: str.optional(), suffix: str.optional() }),
]);
const TextValidation = {
  minLength: rule(num).optional(),
  maxLength: rule(num).optional(),
  pattern: rule(str).optional(),
};
const choice = {
  label: str,
  options: OptionsSource,
  randomize: bool.optional(),
  reshuffleInLoop: bool.optional(),
};

const component = <F extends string, T extends string, P extends z.ZodRawShape>(
  componentFamily: F,
  template: T,
  props: P,
) =>
  z.object({
    id: str.optional(),
    componentFamily: z.literal(componentFamily),
    template: z.literal(template),
    props: z.object(props),
  });

const response = <T extends string, P extends z.ZodRawShape>(
  template: T,
  props: P,
) =>
  component('response', template, {
    dataKey: str,
    required: bool.optional(),
    errorMessage: str.optional(),
    labelTooltip: str.optional(),
    ...props,
  });

const ScreenComponent = z.discriminatedUnion('template', [
  component('content', 'rich-text', { content: str }),
  component('content', 'image', {
    url: str,
    alt: str,
    className: str.optional(),
  }),
  component('content', 'video', {
    url: str,
    autoplay: bool.optional(),
    muted: bool.optional(),
    loop: bool.optional(),
    controls: bool.optional(),
  }),
  component('content', 'audio', {
    url: str,
    autoplay: bool.optional(),
    loop: bool.optional(),
    controls: bool.optional(),
  }),
  component('content', 'accordion', { title: str, body: str }),
  response('slider', {
    label: str,
    min: num.optional(),
    max: num.optional(),
    step: num.optional(),
    defaultValue: num.optional(),
    minLabel: str.optional(),
    maxLabel: str.optional(),
    showValue: bool.optional(),
    tooltip: Tooltip.optional(),
    minValue: rule(num).optional(),
    maxValue: rule(num).optional(),
  }),
  response('range-slider', {
    label: str,
    min: num.optional(),
    max: num.optional(),
    step: num.optional(),
    defaultValue: z.tuple([num, num]).optional(),
    minLabel: str.optional(),
    maxLabel: str.optional(),
    showValue: bool.optional(),
    tooltip: Tooltip.optional(),
  }),
  response('single-checkbox', {
    label: str,
    defaultValue: bool,
    shouldBe: bool.optional(),
  }),
  response('text-input', {
    label: str,
    placeholder: str.optional(),
    ...TextValidation,
  }),
  response('text-area', {
    label: str,
    placeholder: str.optional(),
    lines: num.optional(),
    ...TextValidation,
  }),
  response('date-input', { label: str }),
  response('time-input', { label: str }),
  response('dropdown', choice),
  response('radio', {
    ...choice,
    direction: z.enum(['horizontal', 'vertical']).optional(),
  }),
  response('checkboxes', {
    ...choice,
    min: num.optional(),
    max: num.optional(),
  }),
  response('numeric-input', {
    label: str,
    placeholder: str.optional(),
    min: num.optional(),
    max: num.optional(),
    step: num.optional(),
    defaultValue: num.optional(),
  }),
  response('likert-scale', { label: str, options: LikertOptionsSource }),
  component('layout', 'button', {
    text: str.optional(),
    disabled: bool.optional(),
    alignBottom: bool.optional(),
    payload: z.object({ dataKey: str, value: z.unknown() }).optional(),
  }),
  z.object({
    id: str.optional(),
    componentFamily: z.literal('layout'),
    template: z.literal('group'),
    props: z.object({
      name: str,
      get components() {
        return z.array(ScreenComponent);
      },
    }),
  }),
  z.object({
    id: str.optional(),
    componentFamily: z.literal('control'),
    template: z.literal('conditional'),
    props: z.object({
      if: Condition,
      get then() {
        return ScreenComponent;
      },
      get else() {
        return ScreenComponent.optional();
      },
    }),
  }),
  z.object({
    id: str.optional(),
    componentFamily: z.literal('control'),
    template: z.literal('for-each'),
    props: z.intersection(
      z.discriminatedUnion('type', [
        z.object({ type: z.literal('static'), values: z.array(z.unknown()) }),
        z.object({ type: z.literal('dynamic'), dataKey: str }),
      ]),
      z.object({
        id: str,
        get component() {
          return ScreenComponent;
        },
        randomized: bool.optional(),
        reshuffleInLoop: bool.optional(),
      }),
    ),
  }),
]);

// ─── Nodes ──────────────────────────────────────────────────────────────────

const named = { name: str, description: str.optional() };
const Stepper = z.object({
  label: str.optional(),
  style: z.enum(['continuous', 'dashed']),
});
const inputs = z.array(str);

const Formula = z.discriminatedUnion('type', [
  z.object({ type: z.enum(['sum', 'mean', 'min', 'max']), inputs }),
  z.object({ type: z.literal('count'), inputs, where: Condition.optional() }),
  z.object({
    type: z.literal('conditional'),
    condition: Condition,
    then: z.union([str, num, bool]),
    else: z.union([str, num, bool]),
  }),
  z.object({
    type: z.literal('lookup'),
    input: str,
    // The runtime coerces `when` with Number(), so numeric strings run too.
    table: z.array(
      z.object({ when: z.union([num, str]), then: z.union([str, num]) }),
    ),
    default: z.union([str, num]).optional(),
  }),
  z.object({
    type: z.literal('sample'),
    input: z.union([str, z.array(z.unknown())]),
    n: z.union([num, str]),
  }),
  z.object({
    type: z.literal('split'),
    input: z.union([str, z.array(z.unknown())]),
    mode: z.enum(['into', 'size']),
    n: num,
  }),
  z.discriminatedUnion('op', [
    z.object({
      type: z.literal('loop-aggregate'),
      loopId: str,
      op: z.literal('count'),
      where: Condition.optional(),
    }),
    z.object({
      type: z.literal('loop-aggregate'),
      loopId: str,
      op: z.enum(['sum', 'mean', 'min', 'max']),
      field: str,
      where: Condition.optional(),
    }),
  ]),
  z.object({
    type: z.literal('collect-loop'),
    loopId: str,
    screen: str.optional(),
    omitKeys: z.array(str).optional(),
  }),
]);

const node = <T extends string, P extends z.ZodType>(type: T, props: P) =>
  z.object({ id: str, type: z.literal(type), props });

const Node = z.discriminatedUnion('type', [
  z.object({
    id: str,
    type: z.literal('start'),
    props: z
      .object({ name: str, param: z.object({ key: str, value: str }) })
      .optional(),
  }),
  node('checkpoint', z.object({ name: str })),
  node('screen', z.object({ slug: str })),
  node(
    'branch',
    z.object({
      ...named,
      branches: z.array(
        z.object({
          id: str,
          name: str,
          description: str.optional(),
          config: Condition,
        }),
      ),
    }),
  ),
  node(
    'path',
    z.object({
      ...named,
      randomized: bool.optional(),
      stepper: Stepper.optional(),
    }),
  ),
  node(
    'fork',
    z.object({
      ...named,
      forks: z.array(
        z.object({
          id: str,
          name: str,
          description: str.optional(),
          weight: num.optional(),
        }),
      ),
    }),
  ),
  node(
    'loop',
    z.intersection(
      z.discriminatedUnion('type', [
        z.object({
          type: z.literal('static'),
          values: z.array(z.union([str, z.record(str, z.unknown())])),
        }),
        z.object({ type: z.literal('dynamic'), dataKey: str }),
      ]),
      z.object({
        stepper: Stepper.optional(),
        randomized: bool.optional(),
        itemKey: str.optional(),
      }),
    ),
  ),
  node(
    'compute',
    z.object({
      ...named,
      computations: z.array(z.object({ outputKey: str, formula: Formula })),
    }),
  ),
  node('data', z.object({ ...named, data: z.record(str, z.unknown()) })),
  z.object({ id: str, type: z.literal('end') }),
]);

// ─── Edges ──────────────────────────────────────────────────────────────────

const Edge = z.discriminatedUnion('type', [
  z.object({
    type: z.enum([
      'sequential',
      'branch-condition',
      'branch-default',
      'loop-template',
      'fork-edge',
    ]),
    from: str,
    to: str,
  }),
  z.object({
    type: z.literal('path-contains'),
    from: str,
    to: str,
    order: num,
  }),
]);

// ─── Flow ───────────────────────────────────────────────────────────────────

type MessageTreeShape = { [key: string]: string | MessageTreeShape };
const MessageTree: z.ZodType<MessageTreeShape> = z.record(
  str,
  z.union([str, z.lazy(() => MessageTree)]),
);

const Flow = z.object({
  nodes: z.array(Node),
  edges: z.array(Edge),
  screens: z
    .array(
      z.object({
        slug: str,
        components: z.array(ScreenComponent),
        minDuration: z.object({ ms: num, message: str.optional() }).optional(),
      }),
    )
    .optional(),
  options: z.record(str, z.array(Option)).optional(),
  dictionary: z.record(str, MessageTree).optional(),
  defaultLocale: str.optional(),
});

// Every typed ExperimentFlow must parse: the schema may never reject what the
// TypeScript model allows.
type Accepts<T extends z.input<typeof Flow>> = T;
export type _FlowFitsShape = Accepts<ExperimentFlow>;

const CATEGORY: Record<string, ErrorCategory> = {
  nodes: 'node',
  edges: 'edge',
  screens: 'screen',
  options: 'component',
  dictionary: 'reference',
};

function location(path: PropertyKey[]): string {
  return path
    .map((key, i) =>
      typeof key === 'number'
        ? `[${key}]`
        : `${i === 0 ? '' : '.'}${String(key)}`,
    )
    .join('');
}

export function checkShape(input: unknown): ValidationError[] {
  const result = Flow.safeParse(input);
  if (result.success) return [];
  return result.error.issues.map((issue) => {
    const where = location(issue.path);
    const top = String(issue.path[0] ?? '');
    return {
      code: 'invalid-shape',
      category: issue.path.includes('components')
        ? 'component'
        : (CATEGORY[top] ?? 'node'),
      message: `${where ? `${where}: ` : 'Config: '}${issue.message}`,
    };
  });
}
