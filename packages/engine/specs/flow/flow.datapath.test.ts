import { describe, expect, it } from 'vitest';
import { getScreenView, startExperiment, traverse } from '@experiment-hub/engine/flow';
import { ExperimentFlow } from '@experiment-hub/engine/types';
import { makeScreen, seq } from '../test-helpers';

type Node = ExperimentFlow['nodes'][0];

// Compute node that copies `input` into output `v`.
const copy = (id: string, input: `$$${string}`): Node => ({
  id,
  type: 'compute',
  props: {
    name: id,
    computations: [{ outputKey: 'v', formula: { type: 'sum', inputs: [input] } }],
  },
});

const alwaysDefault = (id: string): Node => ({
  id,
  type: 'branch',
  props: {
    name: id,
    branches: [
      {
        id: 'never',
        name: 'never',
        config: { type: 'simple', operator: 'eq', dataKey: '$$none.x', value: 1 },
      },
    ],
  },
});

describe('auto-traversed nodes inside a path keep the path dataPath', () => {
  it('a compute reached from a branch writes under the path', async () => {
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'P', type: 'path', props: { name: 'P' } },
        makeScreen('screen-q', 'q'),
        alwaysDefault('branch-b'),
        copy('c', '$$P.q.x'),
        makeScreen('screen-after', 'after'),
      ],
      edges: [
        seq('start', 'P'),
        { type: 'path-contains', from: 'P', to: 'screen-q', order: 0 },
        { type: 'path-contains', from: 'P', to: 'branch-b', order: 1 },
        { type: 'branch-default', from: 'branch-b', to: 'c' },
        seq('P', 'screen-after'),
      ],
    };

    let step = await startExperiment(flow, 'start');
    step = await traverse(step, { x: 5 });
    expect(getScreenView(step)?.slug).toBe('after');
    expect(step.context.data).toEqual({ P: { q: { x: 5 }, c: { v: 5 } } });
  });

  it('a data node reached from a fork writes under the path', async () => {
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'P', type: 'path', props: { name: 'P' } },
        makeScreen('screen-q', 'q'),
        {
          id: 'fork-f',
          type: 'fork',
          props: { name: 'f', forks: [{ id: 'only', name: 'only' }] },
        },
        { id: 'd', type: 'data', props: { name: 'd', data: { arm: 'only' } } },
        makeScreen('screen-after', 'after'),
      ],
      edges: [
        seq('start', 'P'),
        { type: 'path-contains', from: 'P', to: 'screen-q', order: 0 },
        { type: 'path-contains', from: 'P', to: 'fork-f', order: 1 },
        { type: 'fork-edge', from: 'fork-f.only', to: 'd' },
        seq('P', 'screen-after'),
      ],
    };

    let step = await startExperiment(flow, 'start');
    step = await traverse(step, {});
    expect(step.context.data).toEqual({ P: { q: {}, d: { arm: 'only' } } });
  });

  it('a compute after a checkpoint writes under the path', async () => {
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'P', type: 'path', props: { name: 'P' } },
        makeScreen('screen-q', 'q'),
        { id: 'cp', type: 'checkpoint', props: { name: 'mid' } },
        copy('c', '$$P.q.x'),
        makeScreen('screen-after', 'after'),
      ],
      edges: [
        seq('start', 'P'),
        { type: 'path-contains', from: 'P', to: 'screen-q', order: 0 },
        { type: 'path-contains', from: 'P', to: 'cp', order: 1 },
        seq('cp', 'c'),
        seq('P', 'screen-after'),
      ],
    };

    let step = await startExperiment(flow, 'start');
    step = await traverse(step, { x: 2 });
    expect(step.context.data).toEqual({ P: { q: { x: 2 }, c: { v: 2 } } });
  });
});

describe('auto-traversed nodes inside a loop write under the iteration', () => {
  // A top-level data node feeding the in-loop computes.
  const seed: Node = { id: 'seed', type: 'data', props: { name: 'seed', data: { k: 7 } } };

  it('a compute template step writes under every iteration, including the first', async () => {
    // seed → loop L[a, b], template: c → screen-item
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        seed,
        { id: 'L', type: 'loop', props: { type: 'static', values: ['a', 'b'] } },
        copy('c', '$$seed.k'),
        makeScreen('screen-item', 'item'),
        makeScreen('screen-after', 'after'),
      ],
      edges: [
        seq('start', 'seed'),
        seq('seed', 'L'),
        { type: 'loop-template', from: 'L', to: 'c' },
        seq('c', 'screen-item'),
        seq('L', 'screen-after'),
      ],
    };

    let step = await startExperiment(flow, 'start');
    step = await traverse(step, {});
    step = await traverse(step, {});
    expect(getScreenView(step)?.slug).toBe('after');
    expect(step.context.data).toEqual({
      seed: { k: 7 },
      L: {
        a: { c: { v: 7 }, item: {} },
        b: { c: { v: 7 }, item: {} },
      },
    });
  });

  it('a compute reached from a branch in the template writes under the iteration', async () => {
    // seed → loop L[a, b], template: screen-item → branch-b (default → c)
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        seed,
        { id: 'L', type: 'loop', props: { type: 'static', values: ['a', 'b'] } },
        makeScreen('screen-item', 'item'),
        alwaysDefault('branch-b'),
        copy('c', '$$seed.k'),
        makeScreen('screen-after', 'after'),
      ],
      edges: [
        seq('start', 'seed'),
        seq('seed', 'L'),
        { type: 'loop-template', from: 'L', to: 'screen-item' },
        seq('screen-item', 'branch-b'),
        { type: 'branch-default', from: 'branch-b', to: 'c' },
        seq('L', 'screen-after'),
      ],
    };

    let step = await startExperiment(flow, 'start');
    step = await traverse(step, {});
    step = await traverse(step, {});
    expect(getScreenView(step)?.slug).toBe('after');
    expect(step.context.data).toEqual({
      seed: { k: 7 },
      L: {
        a: { item: {}, c: { v: 7 } },
        b: { item: {}, c: { v: 7 } },
      },
    });
  });

  it('a path template entered on the first iteration nests under the iteration', async () => {
    // seed → loop L[a, b], template: path P[c, screen-item]
    const flow: ExperimentFlow = {
      nodes: [
        { id: 'start', type: 'start' },
        seed,
        { id: 'L', type: 'loop', props: { type: 'static', values: ['a', 'b'] } },
        { id: 'P', type: 'path', props: { name: 'P' } },
        copy('c', '$$seed.k'),
        makeScreen('screen-item', 'item'),
        makeScreen('screen-after', 'after'),
      ],
      edges: [
        seq('start', 'seed'),
        seq('seed', 'L'),
        { type: 'loop-template', from: 'L', to: 'P' },
        { type: 'path-contains', from: 'P', to: 'c', order: 0 },
        { type: 'path-contains', from: 'P', to: 'screen-item', order: 1 },
        seq('L', 'screen-after'),
      ],
    };

    let step = await startExperiment(flow, 'start');
    step = await traverse(step, {});
    step = await traverse(step, {});
    expect(getScreenView(step)?.slug).toBe('after');
    expect(step.context.data).toEqual({
      seed: { k: 7 },
      L: {
        a: { P: { c: { v: 7 }, item: {} } },
        b: { P: { c: { v: 7 }, item: {} } },
      },
    });
  });
});
