import {
  ResponseComponent,
  NumericInputComponent,
} from '@experiment-hub/engine/components/response';
import {
  augmentSubmitData,
  buildScreenBindings,
} from '@experiment-hub/engine/screen-bindings';
import { Context } from '@experiment-hub/engine/types';
import { describe, expect, it, vi } from 'vitest';

describe('augmentSubmitData', () => {
  it('returns data unchanged when context has no shuffled options', () => {
    const data = { rating: '3' };
    const context: Context = {};
    expect(augmentSubmitData(data, context)).toEqual({ rating: '3' });
  });

  it('returns data unchanged when shuffledOptions is empty', () => {
    const data = { rating: '3' };
    const context: Context = { screenData: { shuffledOptions: {} } };
    expect(augmentSubmitData(data, context)).toEqual({ rating: '3' });
  });

  it('appends :order key for each shuffled field present in data', () => {
    const data = { rating: '2' };
    const context: Context = {
      screenData: {
        shuffledOptions: {
          rating: [
            { label: 'Low', value: '1' },
            { label: 'High', value: '3' },
            { label: 'Med', value: '2' },
          ],
        },
      },
    };
    expect(augmentSubmitData(data, context)).toEqual({
      rating: '2',
      'rating:order': ['1', '3', '2'],
    });
  });

  it('skips shuffled fields not present in data', () => {
    const data = { other: 'x' };
    const context: Context = {
      screenData: {
        shuffledOptions: {
          rating: [
            { label: 'Low', value: '1' },
            { label: 'High', value: '3' },
          ],
        },
      },
    };
    expect(augmentSubmitData(data, context)).toEqual({ other: 'x' });
  });

  it('handles multiple shuffled fields in a single submission', () => {
    const data = { q1: 'a', q2: 'b' };
    const context: Context = {
      screenData: {
        shuffledOptions: {
          q1: [
            { label: 'A', value: 'a' },
            { label: 'B', value: 'b' },
          ],
          q2: [
            { label: 'Y', value: 'y' },
            { label: 'B', value: 'b' },
          ],
        },
      },
    };
    expect(augmentSubmitData(data, context)).toEqual({
      q1: 'a',
      'q1:order': ['a', 'b'],
      q2: 'b',
      'q2:order': ['y', 'b'],
    });
  });

  it('does not mutate the original data object', () => {
    const data = { rating: '1' };
    const context: Context = {
      screenData: {
        shuffledOptions: {
          rating: [{ label: 'Low', value: '1' }],
        },
      },
    };
    augmentSubmitData(data, context);
    expect(data).toEqual({ rating: '1' });
  });

  it('appends <foreachId>:order for randomized for-each presentation orders', () => {
    const data = {
      'recommend-tennis': 'yes',
      'recommend-golf': 'no',
      'recommend-squash': 'yes',
    };
    const context: Context = {
      screenData: {
        shuffledForeachOrders: {
          'sport-items': ['golf', 'squash', 'tennis'],
        },
      },
    };
    expect(augmentSubmitData(data, context)).toEqual({
      ...data,
      'sport-items:order': ['golf', 'squash', 'tennis'],
    });
  });

  it('records for-each order even though the id is not a data key', () => {
    const data = {};
    const context: Context = {
      screenData: {
        shuffledForeachOrders: { items: ['b', 'a'] },
      },
    };
    expect(augmentSubmitData(data, context)).toEqual({
      'items:order': ['b', 'a'],
    });
  });

  it('appends both option and for-each orders together', () => {
    const data = { q1: 'a' };
    const context: Context = {
      screenData: {
        shuffledOptions: {
          q1: [
            { label: 'A', value: 'a' },
            { label: 'B', value: 'b' },
          ],
        },
        shuffledForeachOrders: { items: ['y', 'x'] },
      },
    };
    expect(augmentSubmitData(data, context)).toEqual({
      q1: 'a',
      'q1:order': ['a', 'b'],
      'items:order': ['y', 'x'],
    });
  });
});

describe('buildScreenBindings validation (#119)', () => {
  function bind(component: ResponseComponent, context: Context = {}) {
    const { schema, defaultValues } = buildScreenBindings([component], context);
    return {
      submit: (values: Record<string, unknown>) =>
        schema.safeParse({ ...defaultValues, ...values }),
      messages: (values: Record<string, unknown>) => {
        const result = schema.safeParse({ ...defaultValues, ...values });
        return result.success ? [] : result.error.issues.map((i) => i.message);
      },
    };
  }

  describe('numeric-input', () => {
    const age = (props: Partial<NumericInputComponent['props']> = {}) =>
      ({
        componentFamily: 'response',
        template: 'numeric-input',
        props: { dataKey: 'age', label: 'Age', ...props },
      }) as const;

    it('rejects an untouched required field instead of collecting 0', () => {
      expect(bind(age()).messages({})).toEqual(['This field is required']);
    });

    it('rejects a cleared required field', () => {
      expect(bind(age()).messages({ age: NaN })).toEqual([
        'This field is required',
      ]);
    });

    it('collects null for an untouched or cleared optional field', () => {
      const { submit } = bind(age({ required: false, min: 1 }));
      expect(submit({})).toMatchObject({ success: true, data: { age: null } });
      expect(submit({ age: NaN })).toMatchObject({
        success: true,
        data: { age: null },
      });
    });

    it('still enforces min and max on a typed value', () => {
      const { messages } = bind(age({ required: false, min: 1, max: 9 }));
      expect(messages({ age: 0 })).toEqual(['Must be at least 1']);
      expect(messages({ age: 10 })).toEqual(['Must be at most 9']);
    });
    it('keeps errorMessage for the required check only', () => {
      const { messages } = bind(age({ min: 1, errorMessage: 'How old?' }));
      expect(messages({})).toEqual(['How old?']);
      expect(messages({ age: 0 })).toEqual(['Must be at least 1']);
    });
  });

  describe('optional text fields', () => {
    it.each(['text-input', 'text-area'] as const)(
      '%s accepts an empty submit despite minLength and pattern',
      (template) => {
        const { submit, messages } = bind({
          componentFamily: 'response',
          template,
          props: {
            dataKey: 'code',
            label: 'Code',
            required: false,
            minLength: { value: 3 },
            pattern: { value: '^[A-Z]+$' },
          },
        });
        expect(submit({})).toMatchObject({ success: true, data: { code: '' } });
        expect(messages({ code: 'ab' })).toEqual([
          'Must be at least 3 characters',
          'Invalid format',
        ]);
      },
    );
  });

  it('treats an invalid pattern as no pattern instead of throwing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { submit } = bind({
      componentFamily: 'response',
      template: 'text-input',
      props: { dataKey: 'code', label: 'Code', pattern: { value: '(' } },
    });
    expect(submit({ code: 'anything' }).success).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"("'));
    warn.mockRestore();
  });

  describe('checkboxes errorMessage', () => {
    const picks = {
      componentFamily: 'response',
      template: 'checkboxes',
      props: {
        dataKey: 'picks',
        label: 'Picks',
        options: ['a', 'b', 'c'].map((v) => ({ label: v, value: v })),
        min: 2,
        max: 2,
        errorMessage: 'Pick some',
      },
    } as const;

    it('applies to the required/min check', () => {
      expect(bind(picks).messages({ picks: ['a'] })).toEqual(['Pick some']);
    });

    it('does not replace the max message', () => {
      expect(bind(picks).messages({ picks: ['a', 'b', 'c'] })).toEqual([
        'Select at most 2 options',
      ]);
    });
  });

  it('takes built-in messages from the study dictionary, English otherwise', () => {
    const code = {
      componentFamily: 'response',
      template: 'text-input',
      props: { dataKey: 'code', label: 'Code', maxLength: { value: 2 } },
    } as const;
    const es = bind(code, {
      messages: {
        'validation.required': 'Campo obligatorio',
        'validation.maxLength': 'Máximo {value} caracteres',
      },
    });
    expect(es.messages({})).toEqual(['Campo obligatorio']);
    expect(es.messages({ code: 'abc' })).toEqual(['Máximo 2 caracteres']);
    expect(bind(code).messages({ code: 'abc' })).toEqual([
      'Must be at most 2 characters',
    ]);
  });
});
