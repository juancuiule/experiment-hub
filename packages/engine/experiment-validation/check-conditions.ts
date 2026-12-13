import { flatMap, Handlers, on } from '../component-walker';
import { Condition } from '../conditions';
import { Formula } from '../nodes';
import { ExperimentFlow } from '../types';
import { ErrorCategory, ValidationError } from './types';
import { validateConditionStructure } from './validate-condition-structure';

function formulaConditions(formula: Formula): Condition[] {
  switch (formula.type) {
    case 'count':
    case 'loop-aggregate':
      return formula.where ? [formula.where] : [];
    case 'conditional':
      return [formula.condition];
    default:
      return [];
  }
}

const componentConditions: Handlers<Condition, void> = [
  on({ template: 'conditional' }, (c, _s, recur) => [
    c.props.if,
    ...recur([c.props.then], _s),
    ...(c.props.else ? recur([c.props.else], _s) : []),
  ]),
  on({ template: 'group' }, (c, _s, recur) => recur(c.props.components, _s)),
  on({ template: 'for-each' }, (c, _s, recur) =>
    recur([c.props.component], _s),
  ),
];

// Structural checks for every condition the runtime evaluates: branch arms,
// conditional components, and the count / conditional / loop-aggregate
// formulas of compute nodes.
export function checkConditions(flow: ExperimentFlow): ValidationError[] {
  const conditions: Array<[Condition, ErrorCategory]> = [
    ...flow.nodes.flatMap((node): Array<[Condition, ErrorCategory]> => {
      switch (node.type) {
        case 'branch':
          return node.props.branches.map((b) => [b.config, 'branch']);
        case 'compute':
          return node.props.computations
            .flatMap(({ formula }) => formulaConditions(formula))
            .map((c) => [c, 'node']);
        default:
          return [];
      }
    }),
    ...(flow.screens ?? []).flatMap((screen) =>
      flatMap(screen.components, undefined, componentConditions).map(
        (c): [Condition, ErrorCategory] => [c, 'component'],
      ),
    ),
  ];
  return conditions.flatMap(([condition, category]) =>
    validateConditionStructure(condition, category),
  );
}
