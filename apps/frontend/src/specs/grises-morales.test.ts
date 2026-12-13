import {
  getScreenView,
  startExperiment,
  traverse,
} from '@experiment-hub/engine/flow';
import { FlowStep } from '@experiment-hub/engine/types';
import { describe, expect, it } from 'vitest';
import grisesMorales from '@/src/data/experiments/grises-morales';

type Argumento = { id: number; type: 'pro' | 'contra' | 'definicion' };

type DilemaVisto = {
  id: number;
  tipo: string;
  pre: number;
  argumentos: Argumento[];
};

function slugOf(step: FlowStep) {
  return getScreenView(step)?.slug;
}

// Walks one participant through the whole flow, answering each dilema's first
// opinion with `preFor(tipo)`, and records which arguments each dilema showed.
async function participar(preFor: (tipo: string) => number) {
  let step = await startExperiment(grisesMorales);
  const vistos: DilemaVisto[] = [];

  while (slugOf(step) !== 'thanks') {
    const slug = slugOf(step);
    const loopData = step.context.loopData ?? {};
    const dilema = loopData['loop-dilemas'];
    if (slug === 'pre') {
      const tipo = step.context.data?.asignacion.tipos[dilema!.index];
      const pre = preFor(tipo);
      vistos.push({
        id: (dilema!.value as { id: number }).id,
        tipo,
        pre,
        argumentos: [],
      });
      step = await traverse(step, { aceptabilidad: pre, confianza: 60 });
    } else if (slug?.startsWith('argumento-')) {
      const conjunto = slug.slice('argumento-'.length);
      const argumento = loopData[`args-${conjunto}`]!.value as Argumento;
      vistos.at(-1)!.argumentos.push(argumento);
      step = await traverse(step, { acuerdo: 'bastante' });
    } else if (slug === 'post') {
      step = await traverse(step, { aceptabilidad: 70, confianza: 80 });
    } else {
      step = await traverse(step, {});
    }
  }
  return { vistos, step };
}

describe('grises-morales', () => {
  it('shows every dilema once with the five treatments dealt out', async () => {
    for (let run = 0; run < 20; run++) {
      const { vistos } = await participar(() => 80);
      expect(vistos.map((v) => v.id).sort()).toEqual([1, 2, 3, 4, 5]);
      expect(vistos.map((v) => v.tipo).sort()).toEqual([
        'balanceado',
        'balanceado',
        'placebo',
        'tendencioso_a_favor',
        'tendencioso_en_contra',
      ]);
    }
  });

  it('picks the arguments from the treatment and the first opinion', async () => {
    // What each biased treatment shows to someone who accepts or rejects the
    // dilema; an undecided participant gets either at random.
    const reglas = {
      tendencioso_a_favor: { acepta: 'pro,pro', rechaza: 'contra,contra' },
      tendencioso_en_contra: { acepta: 'contra,contra', rechaza: 'pro,pro' },
    };

    for (const pre of [0, 44, 45, 50, 55, 56, 100]) {
      const vistosPorTipo = new Map<string, Set<string>>();
      for (let run = 0; run < 30; run++) {
        const { vistos } = await participar(() => pre);
        for (const visto of vistos) {
          const ids = visto.argumentos.map((a) => a.id);
          expect(ids).toHaveLength(2);
          expect(new Set(ids).size).toBe(2);
          // Six arguments per dilema, numbered in dilema order.
          for (const id of ids) expect(Math.ceil(id / 6)).toBe(visto.id);
          const shown = visto.argumentos.map((a) => a.type).join(',');
          vistosPorTipo.set(
            visto.tipo,
            (vistosPorTipo.get(visto.tipo) ?? new Set()).add(shown),
          );
        }
      }

      const seen = (tipo: string) => [...vistosPorTipo.get(tipo)!].sort();
      expect(seen('placebo')).toEqual(['definicion,definicion']);
      expect(seen('balanceado')).toEqual(['contra,pro', 'pro,contra']);
      for (const [tipo, { acepta, rechaza }] of Object.entries(reglas)) {
        const expected =
          pre > 55
            ? [acepta]
            : pre < 45
              ? [rechaza]
              : ['contra,contra', 'pro,pro'];
        expect(seen(tipo), `${tipo} pre=${pre}`).toEqual(expected);
      }
    }
  });

  it('records answers per dilema and argument, then reaches the thank-you screen', async () => {
    const { vistos, step } = await participar(() => 80);
    const data = step.context.data!;
    expect(slugOf(step)).toBe('thanks');
    for (const visto of vistos) {
      const iteracion = data['loop-dilemas'][visto.id].dilema;
      expect(iteracion.pre).toEqual({ aceptabilidad: 80, confianza: 60 });
      expect(iteracion.post).toEqual({ aceptabilidad: 70, confianza: 80 });
      const [args] = Object.entries(iteracion).filter(([key]) =>
        key.startsWith('args-'),
      );
      const [loopId, respuestas] = args as [
        string,
        Record<string, Record<string, { acuerdo: string }>>,
      ];
      const screen = `argumento-${loopId.slice('args-'.length)}`;
      expect(
        Object.fromEntries(
          Object.entries(respuestas).map(([id, r]) => [id, r[screen]]),
        ),
      ).toEqual(
        Object.fromEntries(
          visto.argumentos.map((a) => [String(a.id), { acuerdo: 'bastante' }]),
        ),
      );
    }
  });
});
