import { describe, expect, it } from 'vitest';
import {
  getScreenView,
  isEnded,
  startExperiment,
  traverse,
} from '@experiment-hub/engine/flow';
import { ExperimentFlow } from '@experiment-hub/engine/types';
import { makeScreen, seq } from '../test-helpers';

const slugOf = (step: Awaited<ReturnType<typeof traverse>>) =>
  getScreenView(step)?.slug ?? null;

describe('end node inside a path', () => {
  // start → path P[screen-consent(0), branch-screen(1), screen-q(2)] → screen-after
  //   branch-screen: consent.agree = 'no' → end; default → screen-q
  const flow: ExperimentFlow = {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'P', type: 'path', props: { name: 'screening' } },
      makeScreen('screen-consent', 'consent'),
      {
        id: 'branch-screen',
        type: 'branch',
        props: {
          name: 'screen out',
          branches: [
            {
              id: 'out',
              name: 'out',
              config: {
                type: 'simple',
                operator: 'eq',
                dataKey: '$$P.consent.agree',
                value: 'no',
              },
            },
          ],
        },
      },
      makeScreen('screen-q', 'q'),
      makeScreen('screen-after', 'after'),
      { id: 'end', type: 'end' },
    ],
    edges: [
      seq('start', 'P'),
      { type: 'path-contains', from: 'P', to: 'screen-consent', order: 0 },
      { type: 'path-contains', from: 'P', to: 'branch-screen', order: 1 },
      { type: 'path-contains', from: 'P', to: 'screen-q', order: 2 },
      { type: 'branch-condition', from: 'branch-screen.out', to: 'end' },
      { type: 'branch-default', from: 'branch-screen', to: 'screen-q' },
      seq('P', 'screen-after'),
    ],
  };

  it('a screen-out branch to end terminates the run and keeps the collected data', async () => {
    let step = await startExperiment(flow, 'start');
    expect(slugOf(step)).toBe('consent');

    step = await traverse(step, { agree: 'no' });

    expect(isEnded(step)).toBe(true);
    expect(slugOf(step)).toBeNull();
    expect(step.context.data).toEqual({ P: { consent: { agree: 'no' } } });
  });

  it('participants who pass the screen-out continue through the path', async () => {
    let step = await startExperiment(flow, 'start');
    step = await traverse(step, { agree: 'yes' });
    expect(slugOf(step)).toBe('q');
    step = await traverse(step, {});
    expect(slugOf(step)).toBe('after');
    expect(isEnded(step)).toBe(false);
  });
});

describe('end node as a direct path child', () => {
  // start → path P[screen-a(0), end(1), screen-b(2)] → screen-after
  const flow: ExperimentFlow = {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'P', type: 'path', props: { name: 'P' } },
      makeScreen('screen-a', 'a'),
      { id: 'end', type: 'end' },
      makeScreen('screen-b', 'b'),
      makeScreen('screen-after', 'after'),
    ],
    edges: [
      seq('start', 'P'),
      { type: 'path-contains', from: 'P', to: 'screen-a', order: 0 },
      { type: 'path-contains', from: 'P', to: 'end', order: 1 },
      { type: 'path-contains', from: 'P', to: 'screen-b', order: 2 },
      seq('P', 'screen-after'),
    ],
  };

  it('ends the run instead of moving on to the next path child', async () => {
    let step = await startExperiment(flow, 'start');
    step = await traverse(step, {});
    expect(isEnded(step)).toBe(true);
    expect(slugOf(step)).toBeNull();
  });
});

describe('end node inside a loop iteration', () => {
  // start → loop L[a, b, c] → screen-after
  //   template: screen-item → branch-stop (@L.value = 'b' → end; default → screen-confirm)
  const flow: ExperimentFlow = {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'L', type: 'loop', props: { type: 'static', values: ['a', 'b', 'c'] } },
      makeScreen('screen-item', 'item'),
      {
        id: 'branch-stop',
        type: 'branch',
        props: {
          name: 'stop',
          branches: [
            {
              id: 'stop',
              name: 'stop',
              config: { type: 'simple', operator: 'eq', dataKey: '@L.value', value: 'b' },
            },
          ],
        },
      },
      makeScreen('screen-confirm', 'confirm'),
      makeScreen('screen-after', 'after'),
      { id: 'end', type: 'end' },
    ],
    edges: [
      seq('start', 'L'),
      { type: 'loop-template', from: 'L', to: 'screen-item' },
      seq('screen-item', 'branch-stop'),
      { type: 'branch-condition', from: 'branch-stop.stop', to: 'end' },
      { type: 'branch-default', from: 'branch-stop', to: 'screen-confirm' },
      seq('L', 'screen-after'),
    ],
  };

  it('ends the run without running later iterations or the node after the loop', async () => {
    let step = await startExperiment(flow, 'start');
    expect(slugOf(step)).toBe('item'); // a
    step = await traverse(step, {});
    expect(slugOf(step)).toBe('confirm'); // a
    step = await traverse(step, {});
    expect(slugOf(step)).toBe('item'); // b
    step = await traverse(step, { n: 2 });

    expect(isEnded(step)).toBe(true);
    expect(slugOf(step)).toBeNull();
    expect(step.context.data?.L).toEqual({
      a: { item: {}, confirm: {} },
      b: { item: { n: 2 } },
    });
  });
});

describe('end node nested in a path inside a loop', () => {
  // start → loop L[a, b] → screen-after
  //   template: path P[screen-item(0), end(1)]
  const flow: ExperimentFlow = {
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'L', type: 'loop', props: { type: 'static', values: ['a', 'b'] } },
      { id: 'P', type: 'path', props: { name: 'P' } },
      makeScreen('screen-item', 'item'),
      { id: 'end', type: 'end' },
      makeScreen('screen-after', 'after'),
    ],
    edges: [
      seq('start', 'L'),
      { type: 'loop-template', from: 'L', to: 'P' },
      { type: 'path-contains', from: 'P', to: 'screen-item', order: 0 },
      { type: 'path-contains', from: 'P', to: 'end', order: 1 },
      seq('L', 'screen-after'),
    ],
  };

  it('ends the whole run from two containers deep', async () => {
    let step = await startExperiment(flow, 'start');
    expect(slugOf(step)).toBe('item');
    step = await traverse(step, {});
    expect(isEnded(step)).toBe(true);
    expect(slugOf(step)).toBeNull();
  });
});
