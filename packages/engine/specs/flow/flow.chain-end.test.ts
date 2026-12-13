import { describe, expect, it } from 'vitest';
import {
  getScreenView,
  isEnded,
  startExperiment,
  traverse,
} from '@experiment-hub/engine/flow';
import { validateExperiment } from '@experiment-hub/engine/experiment-validation';
import { ExperimentFlow, FlowStep } from '@experiment-hub/engine/types';
import { makeScreen, seq } from '../test-helpers';

const slugOf = (step: FlowStep) => getScreenView(step)?.slug ?? null;

const screens = (...slugs: string[]) =>
  slugs.map((slug) => ({ slug, components: [] }));

async function runToEnd(flow: ExperimentFlow) {
  let step = await startExperiment(flow, 'start');
  const shown: string[] = [];
  while (!isEnded(step)) {
    shown.push(slugOf(step)!);
    step = await traverse(step, {});
  }
  return { shown, data: step.context.data };
}

// A chain inside a loop template or a path child runs out of nodes and the
// container moves on (traverse.ts ChainExit), so the node ending it needs no
// sequential edge.
describe('the node that ends a chain inside a container', () => {
  // loop L[x, y] → after
  //   template: first → br (@L.value = x → armA; default → armB) → last
  const reconverging: ExperimentFlow = {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'L', type: 'loop', props: { type: 'static', values: ['x', 'y'] } },
      makeScreen('first'),
      {
        id: 'br',
        type: 'branch',
        props: {
          name: 'br',
          branches: [
            {
              id: 'is-x',
              name: 'is x',
              config: {
                type: 'simple',
                operator: 'eq',
                dataKey: '@L.value',
                value: 'x',
              },
            },
          ],
        },
      },
      makeScreen('armA'),
      makeScreen('armB'),
      makeScreen('last'),
      makeScreen('after'),
      { id: 'end', type: 'end' },
    ],
    edges: [
      seq('start', 'L'),
      { type: 'loop-template', from: 'L', to: 'first' },
      seq('first', 'br'),
      { type: 'branch-condition', from: 'br.is-x', to: 'armA' },
      { type: 'branch-default', from: 'br', to: 'armB' },
      seq('armA', 'last'),
      seq('armB', 'last'),
      seq('L', 'after'),
      seq('after', 'end'),
    ],
    screens: screens('first', 'armA', 'armB', 'last', 'after'),
  };

  it('a branch that reconverges inside a loop template validates and runs', async () => {
    expect(validateExperiment(reconverging)).toEqual([]);

    const { shown } = await runToEnd(reconverging);
    expect(shown).toEqual([
      'first',
      'armA',
      'last',
      'first',
      'armB',
      'last',
      'after',
    ]);
  });

  it('a dynamic loop in the middle of a template chain validates and runs', async () => {
    // seed → L[x, y] → after
    //   template: first → D (over $$seed.items: item) → last
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'seed', type: 'data', props: { name: 'seed', data: { items: ['1', '2'] } } },
        { id: 'L', type: 'loop', props: { type: 'static', values: ['x', 'y'] } },
        makeScreen('first'),
        { id: 'D', type: 'loop', props: { type: 'dynamic', dataKey: '$$seed.items' } },
        makeScreen('item'),
        makeScreen('last'),
        makeScreen('after'),
        { id: 'end', type: 'end' },
      ],
      edges: [
        seq('start', 'seed'),
        seq('seed', 'L'),
        { type: 'loop-template', from: 'L', to: 'first' },
        seq('first', 'D'),
        { type: 'loop-template', from: 'D', to: 'item' },
        seq('D', 'last'),
        seq('L', 'after'),
        seq('after', 'end'),
      ],
      screens: screens('first', 'item', 'last', 'after'),
    };
    expect(validateExperiment(flow)).toEqual([]);

    const { shown } = await runToEnd(flow);
    expect(shown).toEqual([
      'first',
      'item',
      'item',
      'last',
      'first',
      'item',
      'item',
      'last',
      'after',
    ]);
  });

  it('a chain inside a path child validates and runs', async () => {
    // P [first → last] → after
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'P', type: 'path', props: { name: 'P' } },
        makeScreen('first'),
        makeScreen('last'),
        makeScreen('after'),
        { id: 'end', type: 'end' },
      ],
      edges: [
        seq('start', 'P'),
        { type: 'path-contains', from: 'P', to: 'first', order: 0 },
        seq('first', 'last'),
        seq('P', 'after'),
        seq('after', 'end'),
      ],
      screens: screens('first', 'last', 'after'),
    };
    expect(validateExperiment(flow)).toEqual([]);

    const { shown } = await runToEnd(flow);
    expect(shown).toEqual(['first', 'last', 'after']);
  });

  it('a node the top-level chain also reaches still needs its sequential edge', async () => {
    // L[x] → shared (no edge out); template: first → shared
    // At top level, shared ends the run instead of reaching the end node.
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'L', type: 'loop', props: { type: 'static', values: ['x'] } },
        makeScreen('first'),
        makeScreen('shared'),
        { id: 'end', type: 'end' },
      ],
      edges: [
        seq('start', 'L'),
        { type: 'loop-template', from: 'L', to: 'first' },
        seq('first', 'shared'),
        seq('L', 'shared'),
      ],
      screens: screens('first', 'shared'),
    };
    expect(validateExperiment(flow).map((e) => e.message)).toContain(
      'screen node "shared" has no sequential outgoing edge',
    );
  });
});
