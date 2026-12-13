import { validateExperiment } from '@experiment-hub/engine/experiment-validation';
import { describe, expect, it } from 'vitest';

// These integration tests validate the frontend's authored experiment
// configs against the engine validator — the same gate the backend publish
// path runs. They live in the frontend (not the engine package) so the
// engine stays independent of app data. Every entry must validate: the
// corpus is the seed source, and an invalid file previously shipped while
// only a subset was covered here.
describe('authored experiments', () => {
  it('all validate with no errors or warnings', async () => {
    const { EXPERIMENTS } = await import('@/src/data/experiments');
    for (const [slug, experiment] of Object.entries(EXPERIMENTS)) {
      expect(validateExperiment(experiment), `slug "${slug}"`).toEqual([]);
    }
  });

  // The publish gate receives untyped JSON. Stripping the props of any node
  // or top-level component of a real config must yield error codes, never a
  // validator crash.
  it('report malformed variants as invalid-shape without throwing', async () => {
    const { EXPERIMENTS } = await import('@/src/data/experiments');
    for (const [slug, experiment] of Object.entries(EXPERIMENTS)) {
      const variants = [
        ...experiment.nodes
          .filter((node) => node.type !== 'start' && 'props' in node)
          .map((node) => ({
            ...experiment,
            nodes: experiment.nodes.map((n) =>
              n === node ? { id: n.id, type: n.type } : n,
            ),
          })),
        ...(experiment.screens ?? []).flatMap((screen) =>
          screen.components.map((component) => ({
            ...experiment,
            screens: experiment.screens!.map((s) =>
              s === screen
                ? {
                    ...s,
                    components: s.components.map((c) =>
                      c === component
                        ? {
                            componentFamily: c.componentFamily,
                            template: c.template,
                          }
                        : c,
                    ),
                  }
                : s,
            ),
          })),
        ),
      ];
      for (const variant of variants) {
        let codes: string[] = [];
        expect(() => {
          codes = validateExperiment(variant as never).map((e) => e.code);
        }, `slug "${slug}"`).not.toThrow();
        expect(codes, `slug "${slug}"`).toContain('invalid-shape');
      }
    }
  });
});
