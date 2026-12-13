import { flatMap, Handlers, on } from '../component-walker';
import { resolveValuesInString } from '../resolve';
import { FrameworkScreen } from '../screen';
import { ExperimentFlow } from '../types';
import { ValidationError } from './types';

// A response key a screen submits, and the conditional arms it sits in. Two
// fields with the same key only exclude each other when they sit on different
// arms of the same conditional; Screen.tsx unregisters hidden fields, so only
// one arm is ever submitted. Button payloads are left out: a payload writes
// only when its button is clicked, and overriding a field that way is a
// deliberate pattern (a "skip" button that clears the answer).
type Field = { key: string; arms: Map<number, 'then' | 'else'> };
type WalkState = {
  arms: Map<number, 'then' | 'else'>;
  foreachData: Record<string, { index: number; value: unknown }>;
};

const exclusive = (a: Field, b: Field) =>
  [...a.arms].some(([id, arm]) => b.arms.has(id) && b.arms.get(id) !== arm);

function screenFields(screen: FrameworkScreen): Field[] {
  let nextConditional = 0;
  const handlers: Handlers<Field, WalkState> = [
    on({ componentFamily: 'response' }, (c, state) => [
      {
        key: resolveValuesInString(c.props.dataKey, {
          screenData: { foreachData: state.foreachData },
        }),
        arms: state.arms,
      },
    ]),
    on({ template: 'group' }, (c, state, recur) =>
      recur(c.props.components, state),
    ),
    on({ template: 'conditional' }, (c, state, recur) => {
      const id = nextConditional++;
      const arm = (side: 'then' | 'else') => ({
        ...state,
        arms: new Map([...state.arms, [id, side]]),
      });
      return [
        ...recur([c.props.then], arm('then')),
        ...(c.props.else ? recur([c.props.else], arm('else')) : []),
      ];
    }),
    on({ template: 'for-each' }, (c, state, recur) => {
      if (c.props.type !== 'static') return recur([c.props.component], state);
      return c.props.values.flatMap((value, index) =>
        recur([c.props.component], {
          ...state,
          foreachData: { ...state.foreachData, [c.props.id]: { index, value } },
        }),
      );
    }),
  ];
  return flatMap(
    screen.components,
    { arms: new Map(), foreachData: {} },
    handlers,
  );
}

// Every response field on a screen submits under its dataKey, so two that can
// render together silently overwrite each other.
export function checkScreenDataKeys(flow: ExperimentFlow): ValidationError[] {
  return (flow.screens ?? []).flatMap((screen) => {
    const fields = screenFields(screen);
    const duplicated = new Set(
      fields
        .filter((f, j) =>
          fields.some((o, k) => k < j && o.key === f.key && !exclusive(o, f)),
        )
        .map((f) => f.key),
    );
    return [...duplicated].map((key) => ({
      code: 'duplicate-data-key',
      category: 'component' as const,
      message: `Screen "${screen.slug}" has more than one field with dataKey "${key}" that can render together; the last one overwrites the others`,
    }));
  });
}
