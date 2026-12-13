import { z } from 'zod';
import { ResponseComponent } from './components/response';
import { BuiltinMessageKey, builtinMessage } from './i18n';

// An invalid author regex must not take the screen down; until the static
// validator rejects it, the field behaves as if it had no pattern.
function compilePattern(source: string): RegExp | null {
  try {
    return new RegExp(source);
  } catch {
    console.warn(`Ignoring invalid pattern "${source}" in screen validation.`);
    return null;
  }
}

// A numeric input's "no answer" arrives as null (untouched), NaN (cleared,
// via valueAsNumber) or '' / undefined. All of them collect as null.
function toNumberOrNull(v: unknown): unknown {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isNaN(n) ? null : n;
}

// `messages` is the study dictionary (context.messages); built-in fallbacks
// are looked up there before falling back to English. Author-supplied
// `errorMessage`s are returned raw and resolved by the renderer in context.
export function buildFieldSchema(
  component: ResponseComponent,
  messages?: Record<string, string>,
): z.ZodTypeAny {
  const t = (key: BuiltinMessageKey, value?: string | number | boolean) =>
    builtinMessage(key, messages, value);
  const { required = true, errorMessage } = component.props;
  const msg = errorMessage ?? t('validation.required');

  switch (component.template) {
    case 'text-input':
    case 'text-area': {
      const { minLength, maxLength, pattern } = component.props;
      let base = z.string();
      if (required) base = base.min(1, msg);
      if (minLength)
        base = base.min(
          minLength.value,
          minLength.errorMessage ?? t('validation.minLength', minLength.value),
        );
      if (maxLength)
        base = base.max(
          maxLength.value,
          maxLength.errorMessage ?? t('validation.maxLength', maxLength.value),
        );
      const regex = pattern ? compilePattern(pattern.value) : null;
      if (regex)
        base = base.regex(
          regex,
          pattern?.errorMessage ?? t('validation.pattern'),
        );
      // An optional field left blank skips every rule.
      return required ? base : z.union([z.literal(''), base]).optional();
    }

    case 'date-input':
    case 'time-input': {
      const base = z.string();
      return required ? base.min(1, msg) : base.optional();
    }

    case 'dropdown':
    case 'radio': {
      // TODO: add validation to check that selected options is
      // one of valid ones (component.props.options).
      // This requires option resolution in case of dynamic
      // options reference
      const base = z.string();
      return required ? base.min(1, msg) : base.optional();
    }

    case 'checkboxes': {
      // TODO: add validation to check that selected options are among
      // the valid ones (component.props.options). This requires option
      // resolution in case of dynamic options reference
      const { min, max } = component.props;
      let base = z.array(z.string());
      if (required || (min !== undefined && min > 0)) {
        base = base.min(
          min ?? 1,
          errorMessage ??
            (min !== undefined && min > 1
              ? t('validation.minSelected', min)
              : t('validation.atLeastOne')),
        );
      }
      if (max !== undefined) {
        base = base.max(max, t('validation.maxSelected', max));
      }
      return base;
    }

    case 'likert-scale': {
      // TODO: add validation to check that selected option is among
      // the valid ones (component.props.options).
      const base = z.string();
      return required ? base.min(1, msg) : base.optional();
    }

    case 'numeric-input': {
      const { min, max } = component.props;
      let base = z.number({ error: msg });
      if (min !== undefined) base = base.min(min, t('validation.min', min));
      if (max !== undefined) base = base.max(max, t('validation.max', max));
      return z.preprocess(toNumberOrNull, required ? base : base.nullable());
    }

    case 'slider': {
      const { min = 0, max = 100, minValue, maxValue } = component.props;

      const buildCoerceBase = () => {
        let base = z.coerce
          .number()
          .min(min, t('validation.min', min))
          .max(max, t('validation.max', max));
        if (minValue)
          base = base.min(
            minValue.value,
            minValue.errorMessage ?? t('validation.min', minValue.value),
          );
        if (maxValue)
          base = base.max(
            maxValue.value,
            maxValue.errorMessage ?? t('validation.max', maxValue.value),
          );
        return base;
      };

      if (required) {
        // required on a slider means: user must have interacted (value must not be null)
        // First gate on null/undefined, then delegate to the coerce chain for range checks.
        return z
          .preprocess(
            (v) => v,
            z
              .any()
              .refine(
                (v) =>
                  v !== undefined && v !== null && Number.isFinite(Number(v)),
                { message: msg },
              ),
          )
          .pipe(buildCoerceBase() as z.ZodTypeAny) as z.ZodTypeAny;
      }

      // not required: null is accepted (user didn't interact),
      // but if a value is present it must be valid
      return z.union([z.null(), buildCoerceBase()]);
    }

    case 'range-slider': {
      const { min = 0, max = 100 } = component.props;
      const bound = z
        .number()
        .min(min, t('validation.min', min))
        .max(max, t('validation.max', max));
      const pairSchema = z
        .tuple([bound, bound])
        .refine(([lo, hi]) => lo <= hi, {
          message: t('validation.rangeOrder'),
        });

      if (required) {
        return z
          .preprocess(
            (v) => v,
            z
              .any()
              .refine(
                (v) => v !== undefined && v !== null && Array.isArray(v),
                {
                  message: msg,
                },
              ),
          )
          .pipe(pairSchema as z.ZodTypeAny) as z.ZodTypeAny;
      }

      return z.union([z.null(), pairSchema]);
    }

    case 'single-checkbox': {
      const { shouldBe } = component.props;
      if (shouldBe !== undefined) {
        return z.boolean().refine((v) => v === shouldBe, {
          message: errorMessage ?? t('validation.mustBe', shouldBe),
        });
      }
      return required
        ? z.boolean().refine((v) => v === true, { message: msg })
        : z.boolean();
    }
  }
}
