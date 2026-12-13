import { flatMap, Handlers, on } from '../component-walker';
import {
  LikertOption,
  Option,
  ResponseComponent,
} from '../components/response';
import { ExperimentFlow } from '../types';
import { ValidationError } from './types';

type Issue = Pick<ValidationError, 'code' | 'message' | 'severity'>;
type Template = ResponseComponent['template'];
type PropsOf<T extends Template> = Extract<
  ResponseComponent,
  { template: T }
>['props'];
type RuleContext = { sharedOptions: Record<string, Option[]> };
type PropRule<T extends Template> = (
  props: PropsOf<T>,
  context: RuleContext,
) => Issue[];

// The slider and range slider fall back to 0–100 (Slider.tsx, field-schema.ts).
const sliderBounds = (props: { min?: number; max?: number }) => ({
  min: props.min ?? 0,
  max: props.max ?? 100,
});

const issue = (
  code: string,
  message: string,
  severity?: 'warning',
): Issue[] => [{ code, message, ...(severity ? { severity } : {}) }];

// The thumb position divides by (max - min), so a slider needs max > min.
const sliderRange = (props: { min?: number; max?: number }) => {
  const { min, max } = sliderBounds(props);
  return min < max
    ? []
    : issue('invalid-range', `min ${min} must be less than max ${max}`);
};

const numericRange = ({ min, max }: { min?: number; max?: number }) =>
  min !== undefined && max !== undefined && min > max
    ? issue('invalid-range', `min ${min} is greater than max ${max}`)
    : [];

const outOfRange = (value: number, min?: number, max?: number) =>
  (min !== undefined && value < min) || (max !== undefined && value > max);

const defaultOutOfRange = (value: unknown, min?: number, max?: number) =>
  issue(
    'default-out-of-range',
    `defaultValue ${JSON.stringify(value)} is outside the range ${min ?? '-∞'}–${max ?? '∞'}`,
    'warning',
  );

const sliderDefault: PropRule<'slider'> = (props) => {
  const { min, max } = sliderBounds(props);
  return props.defaultValue !== undefined &&
    outOfRange(props.defaultValue, min, max)
    ? defaultOutOfRange(props.defaultValue, min, max)
    : [];
};

const rangeSliderDefault: PropRule<'range-slider'> = (props) => {
  const { min, max } = sliderBounds(props);
  return props.defaultValue?.some((v) => outOfRange(v, min, max))
    ? defaultOutOfRange(props.defaultValue, min, max)
    : [];
};

const numericDefault: PropRule<'numeric-input'> = ({
  defaultValue,
  min,
  max,
}) =>
  defaultValue !== undefined && outOfRange(defaultValue, min, max)
    ? defaultOutOfRange(defaultValue, min, max)
    : [];

const textLength = ({
  minLength,
  maxLength,
}: {
  minLength?: { value: number };
  maxLength?: { value: number };
}) =>
  minLength && maxLength && minLength.value > maxLength.value
    ? issue(
        'invalid-range',
        `minLength ${minLength.value} is greater than maxLength ${maxLength.value}`,
      )
    : [];

// buildFieldSchema compiles the pattern with new RegExp when the screen
// renders, so an invalid one throws there.
const textPattern = ({ pattern }: { pattern?: { value: string } }) => {
  if (!pattern) return [];
  try {
    new RegExp(pattern.value);
    return [];
  } catch (e) {
    return issue(
      'invalid-pattern',
      `pattern "${pattern.value}" is not a valid regular expression: ${(e as Error).message}`,
    );
  }
};

// An option list must offer something to choose, and each value must be
// distinct or the recorded answer cannot tell options apart.
function optionListIssues(
  options: Array<Option | LikertOption>,
): Issue[] {
  if (options.length === 0) {
    return issue('empty-options', 'has no options to choose from');
  }
  const values = options.map((o) => o.value);
  const repeated = [
    ...new Set(values.filter((v, i) => values.indexOf(v) !== i)),
  ];
  return repeated.map((value) => ({
    code: 'duplicate-option-value',
    message: `has more than one option with value "${value}"`,
  }));
}

// Shared sets are checked once at the flow level, and data-driven sources
// are only known at runtime.
const inlineOptions = ({ options }: { options: unknown }): Issue[] =>
  Array.isArray(options) ? optionListIssues(options) : [];

const staticOptionCount = (
  options: PropsOf<'checkboxes'>['options'],
  { sharedOptions }: RuleContext,
): number | undefined => {
  if (Array.isArray(options)) return options.length;
  if (typeof options === 'string' && options.startsWith('%')) {
    return sharedOptions[options.slice(1)]?.length;
  }
  return undefined;
};

// A min above max, or above the number of options, can never be satisfied;
// a max above the number of options never binds.
const selection: PropRule<'checkboxes'> = (props, context) => {
  const { min, max } = props;
  if (min !== undefined && max !== undefined && min > max) {
    return issue('invalid-range', `min ${min} is greater than max ${max}`);
  }
  const count = staticOptionCount(props.options, context);
  if (count === undefined || count === 0) return [];
  if (min !== undefined && min > count) {
    return issue(
      'min-selection-exceeds-options',
      `requires at least ${min} selections but offers ${count} options`,
    );
  }
  if (max !== undefined && max > count) {
    return issue(
      'max-selection-exceeds-options',
      `allows up to ${max} selections but offers ${count} options`,
      'warning',
    );
  }
  return [];
};

const RESPONSE_RULES: { [T in Template]?: PropRule<T>[] } = {
  slider: [sliderRange, sliderDefault],
  'range-slider': [sliderRange, rangeSliderDefault],
  'numeric-input': [numericRange, numericDefault],
  'text-input': [textLength, textPattern],
  'text-area': [textLength, textPattern],
  dropdown: [inlineOptions],
  radio: [inlineOptions],
  checkboxes: [inlineOptions, selection],
  'likert-scale': [inlineOptions],
};

const responseComponents: Handlers<ResponseComponent, void> = [
  on({ componentFamily: 'response' }, (c) => [c]),
  on({ template: 'group' }, (c, _s, recur) => recur(c.props.components, _s)),
  on({ template: 'conditional' }, (c, _s, recur) => [
    ...recur([c.props.then], _s),
    ...(c.props.else ? recur([c.props.else], _s) : []),
  ]),
  on({ template: 'for-each' }, (c, _s, recur) =>
    recur([c.props.component], _s),
  ),
];

// Per-template prop rules for response components, plus the shared option
// sets every choice component can point at.
export function checkComponentProps(flow: ExperimentFlow): ValidationError[] {
  const sharedOptions = flow.options ?? {};
  const context: RuleContext = { sharedOptions };

  const componentErrors = (flow.screens ?? []).flatMap((screen) =>
    flatMap(screen.components, undefined, responseComponents).flatMap((c) => {
      // Indexing the registry by a union of templates loses the pairing
      // between a template and its props; each rule list matches c.template.
      const rules = (RESPONSE_RULES[c.template] ?? []) as PropRule<Template>[];
      return rules
        .flatMap((rule) => rule(c.props as never, context))
        .map((i) => ({
          ...i,
          category: 'component' as const,
          message: `Screen "${screen.slug}" ${c.template} "${c.props.dataKey}": ${i.message}`,
        }));
    }),
  );

  const sharedErrors = Object.entries(sharedOptions).flatMap(([name, list]) =>
    optionListIssues(list).map((i) => ({
      ...i,
      category: 'component' as const,
      message: `Shared option set "%${name}" ${i.message}`,
    })),
  );

  return [...componentErrors, ...sharedErrors];
}
