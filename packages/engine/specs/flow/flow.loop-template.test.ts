import { describe, expect, it } from 'vitest';
import {
  getScreenView,
  isEnded,
  startExperiment,
  traverse,
} from '@experiment-hub/engine/flow';
import { ExperimentFlow, FlowStep } from '@experiment-hub/engine/types';
import { makeScreen, seq } from '../test-helpers';

type Node = ExperimentFlow['nodes'][0];

const slugOf = (step: FlowStep) => getScreenView(step)?.slug ?? null;

const loop = (id: string, values: string[]): Node => ({
  id,
  type: 'loop',
  props: { type: 'static', values },
});

const dataNode = (id: string, data: Record<string, unknown>): Node => ({
  id,
  type: 'data',
  props: { name: id, data },
});

const computeNode = (id: string): Node => ({
  id,
  type: 'compute',
  props: {
    name: id,
    computations: [
      { outputKey: 'n', formula: { type: 'sum', inputs: ['$$d.n', '$$d.n'] } },
    ],
  },
});

const skipBranch = (id: string, loopId: string): Node => ({
  id,
  type: 'branch',
  props: {
    name: id,
    branches: [
      {
        id: 'skip',
        name: 'skip',
        config: {
          type: 'simple',
          operator: 'eq',
          dataKey: `@${loopId}.value`,
          value: 'skip',
        },
      },
    ],
  },
});

describe('loop template that finishes without showing a screen', () => {
  it('a data node template runs every iteration and the run continues after the loop', async () => {
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        loop('L', ['a', 'b']),
        dataNode('d', { n: 1 }),
        makeScreen('screen-after', 'after'),
      ],
      edges: [
        seq('start', 'L'),
        { type: 'loop-template', from: 'L', to: 'd' },
        seq('L', 'screen-after'),
      ],
    };

    const step = await startExperiment(flow, 'start');
    expect(isEnded(step)).toBe(false);
    expect(slugOf(step)).toBe('after');
  });

  it('an auto-only chain template (data → compute) does not end the run', async () => {
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        loop('L', ['a', 'b']),
        dataNode('d', { n: 1 }),
        computeNode('c'),
        makeScreen('screen-after', 'after'),
      ],
      edges: [
        seq('start', 'L'),
        { type: 'loop-template', from: 'L', to: 'd' },
        seq('d', 'c'),
        seq('L', 'screen-after'),
      ],
    };

    const step = await startExperiment(flow, 'start');
    expect(isEnded(step)).toBe(false);
    expect(slugOf(step)).toBe('after');
  });

  it('a path of auto children as the template does not end the run', async () => {
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        loop('L', ['a', 'b']),
        { id: 'P', type: 'path', props: { name: 'P' } },
        dataNode('d', { n: 1 }),
        computeNode('c'),
        makeScreen('screen-after', 'after'),
      ],
      edges: [
        seq('start', 'L'),
        { type: 'loop-template', from: 'L', to: 'P' },
        { type: 'path-contains', from: 'P', to: 'd', order: 0 },
        { type: 'path-contains', from: 'P', to: 'c', order: 1 },
        seq('L', 'screen-after'),
      ],
    };

    const step = await startExperiment(flow, 'start');
    expect(isEnded(step)).toBe(false);
    expect(slugOf(step)).toBe('after');
  });

  it('a nested dynamic loop resolving to [] skips to the next outer iteration', async () => {
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        {
          id: 'outer',
          type: 'loop',
          props: {
            type: 'static',
            itemKey: 'id',
            values: [
              { id: 'a', items: [] },
              { id: 'b', items: ['x', 'y'] },
            ],
          },
        },
        {
          id: 'inner',
          type: 'loop',
          props: { type: 'dynamic', dataKey: '@outer.value.items' as any },
        },
        makeScreen('screen-item', 'item'),
        makeScreen('screen-after', 'after'),
      ],
      edges: [
        seq('start', 'outer'),
        { type: 'loop-template', from: 'outer', to: 'inner' },
        { type: 'loop-template', from: 'inner', to: 'screen-item' },
        seq('outer', 'screen-after'),
      ],
    };

    let step = await startExperiment(flow, 'start');
    expect(slugOf(step)).toBe('item');
    expect(step.context.loopData?.outer?.index).toBe(1);
    expect(step.context.loopData?.inner?.value).toBe('x');

    step = await traverse(step, { v: 'x' });
    expect(step.context.loopData?.inner?.value).toBe('y');
    step = await traverse(step, { v: 'y' });
    expect(slugOf(step)).toBe('after');
    expect(step.context.data?.outer).toEqual({
      b: { inner: { x: { item: { v: 'x' } }, y: { item: { v: 'y' } } } },
    });
  });

  describe('a branch template that skips some iterations', () => {
    // loop L[values] → screen-after
    //   template: branch-skip (@L.value = 'skip' → d-skip; default → screen-item)
    const flowFor = (values: string[]): ExperimentFlow => ({
      nodes: [
        { id: 'start', type: 'start' },
        loop('L', values),
        skipBranch('branch-skip', 'L'),
        dataNode('d-skip', { skipped: true }),
        makeScreen('screen-item', 'item'),
        makeScreen('screen-after', 'after'),
      ],
      edges: [
        seq('start', 'L'),
        { type: 'loop-template', from: 'L', to: 'branch-skip' },
        { type: 'branch-condition', from: 'branch-skip.skip', to: 'd-skip' },
        { type: 'branch-default', from: 'branch-skip', to: 'screen-item' },
        seq('L', 'screen-after'),
      ],
    });

    it('skips a middle iteration and shows the next one', async () => {
      let step = await startExperiment(flowFor(['a', 'skip', 'c']), 'start');
      expect(slugOf(step)).toBe('item');
      expect(step.context.loopData?.L?.value).toBe('a');

      step = await traverse(step, {});
      expect(isEnded(step)).toBe(false);
      expect(slugOf(step)).toBe('item');
      expect(step.context.loopData?.L?.value).toBe('c');

      step = await traverse(step, {});
      expect(slugOf(step)).toBe('after');
    });

    it('skips the first iteration', async () => {
      const step = await startExperiment(flowFor(['skip', 'b']), 'start');
      expect(slugOf(step)).toBe('item');
      expect(step.context.loopData?.L?.value).toBe('b');
    });

    it('leaves the loop when the last iteration is skipped', async () => {
      let step = await startExperiment(flowFor(['a', 'skip']), 'start');
      step = await traverse(step, {});
      expect(isEnded(step)).toBe(false);
      expect(slugOf(step)).toBe('after');
    });
  });
});
