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

// Submits every screen with {} and returns the slugs shown, in order.
async function screensShown(flow: ExperimentFlow): Promise<string[]> {
  const shown: string[] = [];
  let step = await startExperiment(flow, 'start');
  for (let i = 0; i < 20 && !isEnded(step); i++) {
    shown.push(getScreenView(step)?.slug ?? '?');
    step = await traverse(step, {});
  }
  return shown;
}

const jumpBranch: Node = {
  id: 'branch-j',
  type: 'branch',
  props: {
    name: 'jump',
    branches: [
      {
        id: 'never',
        name: 'never',
        config: { type: 'simple', operator: 'eq', dataKey: '$$none.x', value: 1 },
      },
    ],
  },
};

// start → path P[screen-a(0), branch-j(1), screen-b(2), <target>(3), screen-c(4)] → screen-after
//   branch-j default → <target>, skipping screen-b
function jumpFlow(targetNodes: Node[], targetEdges: Edge[]): ExperimentFlow {
  return {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'P', type: 'path', props: { name: 'P' } },
      makeScreen('screen-a', 'a'),
      jumpBranch,
      makeScreen('screen-b', 'b'),
      ...targetNodes,
      makeScreen('screen-c', 'c'),
      makeScreen('screen-after', 'after'),
    ],
    edges: [
      seq('start', 'P'),
      { type: 'path-contains', from: 'P', to: 'screen-a', order: 0 },
      { type: 'path-contains', from: 'P', to: 'branch-j', order: 1 },
      { type: 'path-contains', from: 'P', to: 'screen-b', order: 2 },
      { type: 'path-contains', from: 'P', to: 'T', order: 3 },
      { type: 'path-contains', from: 'P', to: 'screen-c', order: 4 },
      { type: 'branch-default', from: 'branch-j', to: 'T' },
      ...targetEdges,
      seq('P', 'screen-after'),
    ],
  };
}

describe('branch jumping forward to a later path child', () => {
  it('a screen child: continues after it (baseline)', async () => {
    const flow = jumpFlow([makeScreen('T', 't')], []);
    expect(await screensShown(flow)).toEqual(['a', 't', 'c', 'after']);
  });

  it('a loop child: runs it once and continues after it', async () => {
    const flow = jumpFlow(
      [
        { id: 'T', type: 'loop', props: { type: 'static', values: ['x', 'y'] } },
        makeScreen('screen-item', 'item'),
      ],
      [{ type: 'loop-template', from: 'T', to: 'screen-item' }],
    );
    expect(await screensShown(flow)).toEqual(['a', 'item', 'item', 'c', 'after']);
  });

  it('a nested path child: runs it once and continues after it', async () => {
    const flow = jumpFlow(
      [
        { id: 'T', type: 'path', props: { name: 'T' } },
        makeScreen('screen-t1', 't1'),
        makeScreen('screen-t2', 't2'),
      ],
      [
        { type: 'path-contains', from: 'T', to: 'screen-t1', order: 0 },
        { type: 'path-contains', from: 'T', to: 'screen-t2', order: 1 },
      ],
    );
    expect(await screensShown(flow)).toEqual(['a', 't1', 't2', 'c', 'after']);
  });

  it('writes the jumped-to loop data under the outer path once', async () => {
    const flow = jumpFlow(
      [
        { id: 'T', type: 'loop', props: { type: 'static', values: ['x', 'y'] } },
        makeScreen('screen-item', 'item'),
      ],
      [{ type: 'loop-template', from: 'T', to: 'screen-item' }],
    );
    let step = await startExperiment(flow, 'start');
    for (let i = 0; i < 4; i++) step = await traverse(step, { i });
    expect(getScreenView(step)?.slug).toBe('after');
    expect(step.context.data).toEqual({
      P: {
        a: { i: 0 },
        T: { x: { item: { i: 1 } }, y: { item: { i: 2 } } },
        c: { i: 3 },
      },
    });
  });
});
