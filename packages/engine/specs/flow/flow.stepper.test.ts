import { describe, expect, it } from 'vitest';
import {
  getScreenView,
  isEnded,
  startExperiment,
  traverse,
} from '@experiment-hub/engine/flow';
import { ExperimentFlow } from '@experiment-hub/engine/types';
import { makeScreen, seq } from '../test-helpers';

type Node = ExperimentFlow['nodes'][0];
type Edge = ExperimentFlow['edges'][0];

// Walks the run, submitting `answers[slug]` (or {}) on each screen, and
// returns "slug step/total" for every screen shown with a stepper. `step` is
// 1-based, as the label renders it.
async function stepperTrail(
  flow: ExperimentFlow,
  answers: Record<string, Record<string, unknown>> = {},
): Promise<string[]> {
  const trail: string[] = [];
  let step = await startExperiment(flow, 'start');
  for (let i = 0; i < 30 && !isEnded(step); i++) {
    const view = getScreenView(step);
    if (view?.stepper) {
      trail.push(`${view.slug} ${view.stepper.step + 1}/${view.stepper.total}`);
    }
    step = await traverse(step, answers[view?.slug ?? ''] ?? {});
  }
  return trail;
}

// start → path P (with stepper)[...children] → screen-after
function pathFlow(children: Node[], extraNodes: Node[], extraEdges: Edge[]): ExperimentFlow {
  return {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'P', type: 'path', props: { name: 'P', stepper: { style: 'continuous' } } },
      ...children,
      ...extraNodes,
      makeScreen('screen-after', 'after'),
    ],
    edges: [
      seq('start', 'P'),
      ...children.map(
        (c, order): Edge => ({ type: 'path-contains', from: 'P', to: c.id, order }),
      ),
      ...extraEdges,
      seq('P', 'screen-after'),
    ],
  };
}

describe('path stepper counts every screen shown inside the path', () => {
  it('a loop child counts each iteration screen', async () => {
    const flow = pathFlow(
      [
        makeScreen('screen-a', 'a'),
        { id: 'L', type: 'loop', props: { type: 'static', values: ['x', 'y'] } },
        makeScreen('screen-b', 'b'),
      ],
      [makeScreen('screen-item', 'item')],
      [{ type: 'loop-template', from: 'L', to: 'screen-item' }],
    );
    expect(await stepperTrail(flow)).toEqual(['a 1/4', 'item 2/4', 'item 3/4', 'b 4/4']);
  });

  it('a nested path child counts its screens', async () => {
    const flow = pathFlow(
      [
        makeScreen('screen-a', 'a'),
        { id: 'Q', type: 'path', props: { name: 'Q' } },
        makeScreen('screen-b', 'b'),
      ],
      [makeScreen('screen-q1', 'q1'), makeScreen('screen-q2', 'q2')],
      [
        { type: 'path-contains', from: 'Q', to: 'screen-q1', order: 0 },
        { type: 'path-contains', from: 'Q', to: 'screen-q2', order: 1 },
      ],
    );
    expect(await stepperTrail(flow)).toEqual(['a 1/4', 'q1 2/4', 'q2 3/4', 'b 4/4']);
  });

  it('a fork child counts the screens of the arm taken', async () => {
    const flow = pathFlow(
      [
        makeScreen('screen-a', 'a'),
        {
          id: 'F',
          type: 'fork',
          props: {
            name: 'F',
            forks: [
              { id: 'one', name: 'one' },
              { id: 'two', name: 'two' },
            ],
          },
        },
        makeScreen('screen-b', 'b'),
      ],
      [
        makeScreen('screen-f1a', 'f1a'),
        makeScreen('screen-f1b', 'f1b'),
        makeScreen('screen-f2a', 'f2a'),
        makeScreen('screen-f2b', 'f2b'),
      ],
      [
        { type: 'fork-edge', from: 'F.one', to: 'screen-f1a' },
        seq('screen-f1a', 'screen-f1b'),
        { type: 'fork-edge', from: 'F.two', to: 'screen-f2a' },
        seq('screen-f2a', 'screen-f2b'),
      ],
    );
    const trail = await stepperTrail(flow);
    expect(trail.map((t) => t.split(' ')[1])).toEqual(['1/4', '2/4', '3/4', '4/4']);
  });

  it('a loop over data collected inside the path grows the total once it is known', async () => {
    const flow = pathFlow(
      [
        makeScreen('screen-pick', 'pick'),
        { id: 'L', type: 'loop', props: { type: 'dynamic', dataKey: '$$P.pick.items' } },
        makeScreen('screen-b', 'b'),
      ],
      [makeScreen('screen-item', 'item')],
      [{ type: 'loop-template', from: 'L', to: 'screen-item' }],
    );
    expect(await stepperTrail(flow, { pick: { items: ['x', 'y', 'z'] } })).toEqual([
      'pick 1/2',
      'item 2/5',
      'item 3/5',
      'item 4/5',
      'b 5/5',
    ]);
  });

  it('a branch arm inside a loop child counts the screens it adds', async () => {
    // P[screen-a, L[x, y] (template screen-item → branch: @L.value = x → screen-extra), screen-b]
    const flow = pathFlow(
      [
        makeScreen('screen-a', 'a'),
        { id: 'L', type: 'loop', props: { type: 'static', values: ['x', 'y'] } },
        makeScreen('screen-b', 'b'),
      ],
      [
        makeScreen('screen-item', 'item'),
        {
          id: 'branch-extra',
          type: 'branch',
          props: {
            name: 'extra',
            branches: [
              {
                id: 'x',
                name: 'x',
                config: { type: 'simple', operator: 'eq', dataKey: '@L.value', value: 'x' },
              },
            ],
          },
        },
        makeScreen('screen-extra', 'extra'),
        { id: 'noop', type: 'data', props: { name: 'noop', data: {} } },
      ],
      [
        { type: 'loop-template', from: 'L', to: 'screen-item' },
        seq('screen-item', 'branch-extra'),
        { type: 'branch-condition', from: 'branch-extra.x', to: 'screen-extra' },
        { type: 'branch-default', from: 'branch-extra', to: 'noop' },
      ],
    );
    expect(await stepperTrail(flow)).toEqual([
      'a 1/5',
      'item 2/5',
      'extra 3/5',
      'item 4/5',
      'b 5/5',
    ]);
  });
});
