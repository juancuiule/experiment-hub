import { ScreenComponent } from './components';
import { ForEachComponent } from './components/control';
import { ButtonComponent } from './components/layout';
import { hasRandomizedOptions, ResponseComponent } from './components/response';
import { Condition } from './conditions';
import { flatMap, Handlers, on } from './component-walker';
import { mergeContext } from './flow';
import { getValue, resolveValuesInString } from './resolve';
import { Context } from './types';
import { RefPrefix } from './tokens';

export type ForEachMeta = {
  id: string;
  dataKey: `${RefPrefix}${string}`;
};

// The items of the static for-eaches around a field, by for-each id.
export type ForeachItems = NonNullable<
  NonNullable<Context['screenData']>['foreachData']
>;

/**
 * A field whose key is fully resolved at collection time. Its gate is left
 * as authored: consumers resolve it when they evaluate it, with `foreachData`
 * bound, so references read the submitted answers and resolve exactly once.
 */
export type StaticField = {
  kind: 'static';
  key: string;
  gate: Condition | null;
  foreachData?: ForeachItems;
  /** The component this field collects, OR the marker "order" if this is
   *  the :order companion of a randomized response. */
  source:
    | ResponseComponent
    | { kind: 'order'; ref: ResponseComponent }
    | { kind: 'button-payload' };
};

/**
 * A field that templates over a chain of runtime for-each loops.
 * Consumers bind `foreachData`, walk `loops` to materialize iterations, then
 * call `resolveValuesInString(keyTemplate, …)` and (if gate is set)
 * `resolveCondition(gate, …)` per iteration.
 */
export type DynamicField = {
  kind: 'dynamic';
  keyTemplate: string;
  gate: Condition | null;
  foreachData?: ForeachItems;
  loops: [ForEachMeta, ...ForEachMeta[]];
  source:
    | ResponseComponent
    | { kind: 'order'; ref: ResponseComponent }
    | { kind: 'button-payload' };
};

export type Field = StaticField | DynamicField;

// Helpers that operate on `source` — most consumers don't care about
// the response/order distinction except to pick a schema.
export function isOrderMarker(
  source: Field['source'],
): source is { kind: 'order'; ref: ResponseComponent } {
  return 'kind' in source && source.kind === 'order';
}

export function isButtonPayload(
  source: Field['source'],
): source is { kind: 'button-payload' } {
  return 'kind' in source && source.kind === 'button-payload';
}

// ─── Collection ──────────────────────────────────────────────────────────────
type State = { enclosingGate: Condition | null };

function and(a: Condition | null, b: Condition): Condition {
  return a === null ? b : { type: 'and', conditions: [a, b] };
}

/**
 * Walk a screen and produce the flat list of fields it can yield. A single
 * tree traversal that downstream consumers (defaults, schema, key inspection)
 * iterate flat.
 */
export function collectFields(
  components: ScreenComponent[],
  context: Context,
  initialGate: Condition | null = null,
): Field[] {
  const handlers: Handlers<Field, State> = [
    on({ componentFamily: 'response' }, (c, { enclosingGate }) => {
      const key = resolveValuesInString(c.props.dataKey, context);
      const fields: Field[] = [
        { kind: 'static', key, gate: enclosingGate, source: c },
      ];
      if (hasRandomizedOptions(c)) {
        fields.push({
          kind: 'static',
          key: `${key}:order`,
          gate: enclosingGate,
          source: { kind: 'order', ref: c },
        });
      }
      return fields;
    }),

    on(
      { componentFamily: 'layout', template: 'button' },
      (c: ButtonComponent, { enclosingGate }): Field[] => {
        if (!c.props.payload) return [];
        return [
          {
            kind: 'static',
            key: c.props.payload.dataKey,
            gate: enclosingGate,
            source: { kind: 'button-payload' },
          },
        ];
      },
    ),

    on({ componentFamily: 'layout', template: 'group' }, (c, state, recur) =>
      recur(c.props.components, state),
    ),

    on(
      { componentFamily: 'control', template: 'conditional' },
      (c, state, recur) => {
        const thenFields = recur([c.props.then], {
          enclosingGate: and(state.enclosingGate, c.props.if),
        });
        const elseFields = c.props.else
          ? recur([c.props.else], {
              enclosingGate: and(state.enclosingGate, {
                type: 'not',
                condition: c.props.if,
              }),
            })
          : [];
        return [...thenFields, ...elseFields];
      },
    ),

    on(
      { componentFamily: 'control', template: 'for-each' },
      (c, state, recur) => {
        const inner = recur([c.props.component], state);

        if (c.props.type === 'static') {
          // Static for-each: unroll. Each iteration produces a copy of `inner`
          // with the iteration's item baked into the resolved key and carried
          // in `foreachData`. The gate is resolved only when it is evaluated,
          // because its references may read answers submitted on this screen.
          return c.props.values.flatMap((value, index) => {
            const item = { [c.props.id]: { index, value } };
            const subContext = mergeContext(context, {
              screenData: { foreachData: item },
            });
            return inner.map((field): Field => {
              const foreachData = { ...field.foreachData, ...item };
              if (field.kind === 'static') {
                return {
                  ...field,
                  key: resolveValuesInString(field.key, subContext),
                  foreachData,
                };
              }
              // Inner was dynamic: a nested static-around-dynamic case.
              // We still resolve what we can (the static iteration vars are
              // available now), but the dynamic chain stays.
              return {
                ...field,
                keyTemplate: resolveValuesInString(
                  field.keyTemplate,
                  subContext,
                ),
                foreachData,
              };
            });
          });
        }

        // Dynamic for-each: promote each inner field to dynamic, attaching
        // this loop to the chain. Static inner fields become dynamic; already-
        // dynamic inner fields get this loop prepended to their chain.
        const meta: ForEachMeta = { id: c.props.id, dataKey: c.props.dataKey };
        return inner.map((field): Field => {
          if (field.kind === 'static') {
            return {
              kind: 'dynamic',
              keyTemplate: field.key,
              gate: field.gate,
              foreachData: field.foreachData,
              loops: [meta],
              source: field.source,
            };
          }
          return { ...field, loops: [meta, ...field.loops] };
        });
      },
    ),

    on({ componentFamily: 'content' }, (): Field[] => []),
  ];

  return flatMap(components, { enclosingGate: initialGate }, handlers);
}

// Walk a chain of for-each loops, calling `cb` once per concrete iteration
// tuple with the context that has all loop variables bound.
export function iterateLoops(
  chain: [ForEachMeta, ...ForEachMeta[]],
  baseCtx: Context,
  cb: (ctx: Context) => void,
): void {
  function go(remaining: ForEachMeta[], ctx: Context): void {
    if (remaining.length === 0) {
      cb(ctx);
      return;
    }
    const [head, ...rest] = remaining;
    const values = getValue(head.dataKey, ctx);
    if (!Array.isArray(values)) return;
    values.forEach((value, index) => {
      go(
        rest,
        mergeContext(ctx, {
          screenData: { foreachData: { [head.id]: { index, value } } },
        }),
      );
    });
  }
  go(chain, baseCtx);
}

// The items a for-each renders, in presentation order. `index` is always the
// item's position in the source list, so `{{#id.index}}` keys and gates match
// what `iterateLoops` validates and stay stable across participants; a
// randomized for-each only changes the order. A shown value missing from the
// source (a stale order in the editor preview) gets index -1.
export function forEachItems(
  component: ForEachComponent,
  context: Context,
): { value: unknown; index: number }[] {
  const { props } = component;
  const source: unknown =
    props.type === 'static' ? props.values : getValue(props.dataKey, context);
  const sourceItems = Array.isArray(source)
    ? source.map((value, index) => ({ value, index }))
    : [];
  const shown = context.screenData?.shuffledForeachOrders?.[props.id];
  if (!shown) return sourceItems;

  const unclaimed = [...sourceItems];
  return shown.map((value: unknown) => {
    const at = unclaimed.findIndex(
      (item) => JSON.stringify(item.value) === JSON.stringify(value),
    );
    return at === -1 ? { value, index: -1 } : unclaimed.splice(at, 1)[0];
  });
}
