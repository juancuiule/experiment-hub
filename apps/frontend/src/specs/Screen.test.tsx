import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Screen } from '../Screen';
import { useExperimentStore } from '../data/store';
import { FrameworkScreen } from '@experiment-hub/engine/screen';

const noop = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  noop.mockClear();
});

function renderScreen(
  components: FrameworkScreen['components'],
  context = {},
  onNext = noop,
) {
  return render(
    <Screen
      screen={{ slug: 'test', components }}
      isLoading={false}
      onNext={onNext}
      context={context}
    />,
  );
}

describe('rendering', () => {
  it('renders an input with its label', () => {
    renderScreen([
      {
        componentFamily: 'response',
        template: 'text-input',
        props: { dataKey: 'name', label: 'Your name' },
      },
    ]);
    expect(screen.getByLabelText('Your name')).toBeInTheDocument();
  });

  it('renders a checkbox group with all options', () => {
    renderScreen([
      {
        componentFamily: 'response',
        template: 'checkboxes',
        props: {
          dataKey: 'hobbies',
          label: 'Hobbies',
          options: [
            { label: 'Reading', value: 'reading' },
            { label: 'Cooking', value: 'cooking' },
          ],
        },
      },
    ]);
    expect(screen.getByLabelText('Reading')).toBeInTheDocument();
    expect(screen.getByLabelText('Cooking')).toBeInTheDocument();
  });

  it('renders a likert-scale with the correct number of options', () => {
    renderScreen([
      {
        componentFamily: 'response',
        template: 'likert-scale',
        props: {
          dataKey: 'score',
          label: 'Score',
          options: [
            { label: 'Strongly disagree', value: '1' },
            { label: 'Disagree', value: '2' },
            { label: 'Neutral', value: '3' },
            { label: 'Agree', value: '4' },
            { label: 'Strongly agree', value: '5' },
          ],
        },
      },
    ]);
    expect(screen.getAllByRole('radio')).toHaveLength(5);
  });

  it('renders rich-text markdown as HTML', () => {
    renderScreen([
      {
        componentFamily: 'content',
        template: 'rich-text',
        props: { content: '## Hello world' },
      },
    ]);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Hello world' }),
    ).toBeInTheDocument();
  });

  it('renders a button', () => {
    renderScreen([
      {
        componentFamily: 'layout',
        template: 'button',
        props: { text: 'Submit' },
      },
    ]);
    expect(screen.getByRole('button', { name: 'Submit' })).toBeInTheDocument();
  });

  it('renders tooltip text for radio options that have a tooltip', () => {
    renderScreen([
      {
        componentFamily: 'response',
        template: 'radio',
        props: {
          dataKey: 'choice',
          label: 'Pick one',
          options: [
            { label: 'Option A', value: 'a', tooltip: 'Extra info for A' },
            { label: 'Option B', value: 'b' },
          ],
        },
      },
    ]);
    expect(screen.getByText('Extra info for A')).toBeInTheDocument();
  });

  it('renders radio group with horizontal layout when direction is horizontal', () => {
    renderScreen([
      {
        componentFamily: 'response',
        template: 'radio',
        props: {
          dataKey: 'choice',
          label: 'Pick one',
          options: [
            { label: 'Yes', value: 'yes' },
            { label: 'No', value: 'no' },
          ],
          direction: 'horizontal',
        },
      },
    ]);
    const radioGroup = screen.getByRole('radiogroup');
    expect(radioGroup.className).toContain('grid');
    expect(radioGroup.className).not.toContain('flex-col');
  });

  it('renders radio group with vertical layout by default', () => {
    renderScreen([
      {
        componentFamily: 'response',
        template: 'radio',
        props: {
          dataKey: 'choice',
          label: 'Pick one',
          options: [
            { label: 'Yes', value: 'yes' },
            { label: 'No', value: 'no' },
          ],
        },
      },
    ]);
    const radioGroup = screen.getByRole('radiogroup');
    expect(radioGroup.className).toContain('flex-col');
    expect(radioGroup.className).not.toContain('flex-row');
  });

  it('renders tooltip text for checkbox options that have a tooltip', () => {
    renderScreen([
      {
        componentFamily: 'response',
        template: 'checkboxes',
        props: {
          dataKey: 'picks',
          label: 'Pick any',
          options: [
            { label: 'Alpha', value: 'alpha', tooltip: 'Tooltip for alpha' },
            { label: 'Beta', value: 'beta' },
          ],
        },
      },
    ]);
    expect(screen.getByText('Tooltip for alpha')).toBeInTheDocument();
  });
});

describe('label interpolation', () => {
  it('replaces @value in labels with currentItem.value from context', () => {
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'likert-scale',
          props: {
            dataKey: 'enjoyment',
            label: 'How much do you enjoy {{@loop-1.value}}?',
            options: [
              { label: 'A lot', value: '1' },
              { label: 'A little', value: '2' },
            ],
          },
        },
      ],
      { loopData: { 'loop-1': { value: 'soccer', index: 0 } } },
    );
    expect(
      screen.getByText('How much do you enjoy soccer?'),
    ).toBeInTheDocument();
  });

  it('replaces $$ references in labels with context.data values', () => {
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'text-input',
          props: { dataKey: 'note', label: 'Hi {{$$welcome.name}}!' },
        },
      ],
      { data: { welcome: { name: 'Juan' } } },
    );
    expect(screen.getByLabelText('Hi Juan!')).toBeInTheDocument();
  });

  it('replaces @value in rich-text content', () => {
    renderScreen(
      [
        {
          componentFamily: 'content',
          template: 'rich-text',
          props: { content: '## {{@loop-1.value}}' },
        },
      ],
      { loopData: { 'loop-1': { value: 'cooking', index: 1 } } },
    );
    expect(
      screen.getByRole('heading', { level: 2, name: 'cooking' }),
    ).toBeInTheDocument();
  });

  it('resolves @value in radio option labels', () => {
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'radio',
          props: {
            dataKey: 'rating',
            label: 'Rating',
            options: [
              { label: 'I enjoy {{@loop-1.value}}', value: 'yes' },
              { label: "I don't enjoy {{@loop-1.value}}", value: 'no' },
            ],
          },
        },
      ],
      { loopData: { 'loop-1': { value: 'running', index: 0 } } },
    );
    expect(screen.getByLabelText('I enjoy running')).toBeInTheDocument();
    expect(screen.getByLabelText("I don't enjoy running")).toBeInTheDocument();
  });

  it('resolves $$ references in checkboxes option labels', () => {
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'checkboxes',
          props: {
            dataKey: 'picks',
            label: 'Picks',
            options: [
              { label: "{{$$user.name}}'s pick", value: 'a' },
              { label: 'Other', value: 'b' },
            ],
          },
        },
      ],
      { data: { user: { name: 'Juan' } } },
    );
    expect(screen.getByLabelText("Juan's pick")).toBeInTheDocument();
  });

  it('resolves $$ references in text-input placeholder', () => {
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'text-input',
          props: {
            dataKey: 'note',
            label: 'Note',
            placeholder: "e.g. describe {{$$welcome.name}}'s experience",
          },
        },
      ],
      { data: { welcome: { name: 'Maria' } } },
    );
    expect(
      screen.getByPlaceholderText("e.g. describe Maria's experience"),
    ).toBeInTheDocument();
  });

  it('resolves @value in button text', () => {
    renderScreen(
      [
        {
          componentFamily: 'layout',
          template: 'button',
          props: { text: 'Continue to {{@loop-1.value}}' },
        },
      ],
      { loopData: { 'loop-1': { value: 'section 2', index: 1 } } },
    );
    expect(
      screen.getByRole('button', { name: 'Continue to section 2' }),
    ).toBeInTheDocument();
  });

  it('resolves interpolation in image alt text', () => {
    renderScreen(
      [
        {
          componentFamily: 'content',
          template: 'image',
          props: {
            url: 'https://example.com/cat.png',
            alt: 'Photo of {{$$user.name}}',
          },
        },
      ],
      { data: { user: { name: 'Juan' } } },
    );
    expect(
      screen.getByRole('img', { name: 'Photo of Juan' }),
    ).toBeInTheDocument();
  });

  it('resolves interpolation in image src when URL is safe', () => {
    renderScreen(
      [
        {
          componentFamily: 'content',
          template: 'image',
          props: {
            url: 'https://cdn.example.com/{{@loop-1.value}}.png',
            alt: 'Loop image',
          },
        },
      ],
      { loopData: { 'loop-1': { value: 'cat', index: 0 } } },
    );
    expect(screen.getByRole('img', { name: 'Loop image' })).toHaveAttribute(
      'src',
      'https://cdn.example.com/cat.png',
    );
  });

  it('blocks interpolation in image src for unsafe URL schemes', () => {
    renderScreen(
      [
        {
          componentFamily: 'content',
          template: 'image',
          props: { url: '{{$$image.url}}', alt: 'Unsafe image' },
        },
      ],
      { data: { image: { url: 'javascript:alert(1)' } } },
    );
    expect(
      screen.getByRole('img', { name: 'Unsafe image' }),
    ).not.toHaveAttribute('src');
  });
});

describe('validation', () => {
  it('blocks submit and shows error when a required input is empty', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'text-input',
          props: { dataKey: 'name', label: 'Name', required: true },
        },
        {
          componentFamily: 'layout',
          template: 'button',
          props: { text: 'Submit' },
        },
      ],
      {},
      onNext,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).not.toHaveBeenCalled();
    expect(screen.getByText('This field is required')).toBeInTheDocument();
  });

  it('blocks submit and shows error when a required checkbox-group has nothing selected', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'checkboxes',
          props: {
            dataKey: 'activities',
            label: 'Activities',
            required: true,
            options: [{ label: 'Exercise', value: 'exercise' }],
          },
        },
        {
          componentFamily: 'layout',
          template: 'button',
          props: { text: 'Submit' },
        },
      ],
      {},
      onNext,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).not.toHaveBeenCalled();
    expect(
      screen.getByText('Please select at least one option'),
    ).toBeInTheDocument();
  });

  it('blocks submit and shows error when a required likert-scale is not selected', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'likert-scale',
          props: {
            dataKey: 'score',
            label: 'Score',
            options: [
              { label: 'Agree', value: '1' },
              { label: 'Disagree', value: '2' },
            ],
            required: true,
          },
        },
        {
          componentFamily: 'layout',
          template: 'button',
          props: { text: 'Submit' },
        },
      ],
      {},
      onNext,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).not.toHaveBeenCalled();
    expect(screen.getByText('This field is required')).toBeInTheDocument();
  });

  it('does not block submit for optional fields left empty', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'text-input',
          props: { dataKey: 'note', label: 'Optional note', required: false },
        },
        {
          componentFamily: 'layout',
          template: 'button',
          props: { text: 'Submit' },
        },
      ],
      {},
      onNext,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalled();
  });
});

describe('data collection', () => {
  it('calls onNext with input value', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'text-input',
          props: { dataKey: 'name', label: 'Name', required: true },
        },
        {
          componentFamily: 'layout',
          template: 'button',
          props: { text: 'Submit' },
        },
      ],
      {},
      onNext,
    );

    await userEvent.type(screen.getByLabelText('Name'), 'Juan');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith({ name: 'Juan' });
  });

  it('calls onNext with selected checkbox values as array', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'checkboxes',
          props: {
            dataKey: 'activities',
            label: 'Activities',
            required: true,
            options: [
              { label: 'Reading', value: 'reading' },
              { label: 'Cooking', value: 'cooking' },
            ],
          },
        },
        {
          componentFamily: 'layout',
          template: 'button',
          props: { text: 'Submit' },
        },
      ],
      {},
      onNext,
    );

    await userEvent.click(screen.getByLabelText('Reading'));
    await userEvent.click(screen.getByLabelText('Cooking'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith({ activities: ['reading', 'cooking'] });
  });

  it('calls onNext with selected likert-scale value', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'likert-scale',
          props: {
            dataKey: 'score',
            label: 'Score',
            options: [
              { label: 'Strongly disagree', value: '1' },
              { label: 'Disagree', value: '2' },
              { label: 'Neutral', value: '3' },
              { label: 'Agree', value: '4' },
              { label: 'Strongly agree', value: '5' },
            ],
            required: true,
          },
        },
        {
          componentFamily: 'layout',
          template: 'button',
          props: { text: 'Submit' },
        },
      ],
      {},
      onNext,
    );

    await userEvent.click(screen.getByRole('radio', { name: '3 — Neutral' }));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith({ score: '3' });
  });
});

describe('conditional', () => {
  const components: FrameworkScreen['components'] = [
    {
      componentFamily: 'response',
      template: 'radio',
      props: {
        dataKey: 'has-children',
        label: 'Do you have children?',
        options: [
          { label: 'Yes', value: 'yes' },
          { label: 'No', value: 'no' },
        ],
      },
    },
    {
      componentFamily: 'control',
      template: 'conditional',
      props: {
        if: {
          type: 'simple',
          dataKey: '$has-children',
          operator: 'eq',
          value: 'yes',
        },
        then: {
          componentFamily: 'response',
          template: 'numeric-input',
          props: {
            label: 'How many children do you have?',
            dataKey: 'number-of-children',
          },
        },
      },
    },
    {
      componentFamily: 'layout',
      template: 'button',
      props: { text: 'Submit' },
    },
  ];

  it('hides the conditional field by default', () => {
    renderScreen(components);
    expect(
      screen.queryByLabelText('How many children do you have?'),
    ).not.toBeInTheDocument();
  });

  it('shows the conditional field when the condition is met', async () => {
    renderScreen(components);
    await userEvent.click(screen.getByLabelText('Yes'));
    expect(
      screen.getByLabelText('How many children do you have?'),
    ).toBeInTheDocument();
  });

  it('hides the conditional field again when the condition is no longer met', async () => {
    renderScreen(components);
    await userEvent.click(screen.getByLabelText('Yes'));
    await userEvent.click(screen.getByLabelText('No'));
    expect(
      screen.queryByLabelText('How many children do you have?'),
    ).not.toBeInTheDocument();
  });

  it('does not submit the conditional field when condition is no longer met', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(components, {}, onNext);

    await userEvent.click(screen.getByLabelText('Yes'));
    await userEvent.type(
      screen.getByLabelText('How many children do you have?'),
      '20',
    );
    await userEvent.click(screen.getByLabelText('No'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith({ 'has-children': 'no' });
    expect(onNext).not.toHaveBeenCalledWith(
      expect.objectContaining({ 'number-of-children': expect.anything() }),
    );
  });

  it('submits the conditional field value when condition is met', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(components, {}, onNext);

    await userEvent.click(screen.getByLabelText('Yes'));
    await userEvent.type(
      screen.getByLabelText('How many children do you have?'),
      '3',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith({
      'has-children': 'yes',
      'number-of-children': 3,
    });
  });
});

describe('randomize options', () => {
  function shuffledContext(
    dataKey: string,
    order: Array<{ label: string; value: string }>,
  ) {
    return { screenData: { shuffledOptions: { [dataKey]: order } } };
  }

  it('renders radio options in the order provided by context.screenData.shuffledOptions', () => {
    const shuffled = [
      { label: 'C', value: 'c' },
      { label: 'A', value: 'a' },
      { label: 'B', value: 'b' },
    ];
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'radio',
          props: {
            dataKey: 'choice',
            label: 'Choice',
            options: [
              { label: 'A', value: 'a' },
              { label: 'B', value: 'b' },
              { label: 'C', value: 'c' },
            ],
            randomize: true,
          },
        },
      ],
      shuffledContext('choice', shuffled),
    );
    const radios = screen.getAllByRole('radio');
    expect(radios[0]).toHaveAttribute('id', 'choice-c');
    expect(radios[1]).toHaveAttribute('id', 'choice-a');
    expect(radios[2]).toHaveAttribute('id', 'choice-b');
  });

  it('submits value AND :order when radio has randomize:true', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    const shuffled = [
      { label: 'B', value: 'b' },
      { label: 'A', value: 'a' },
    ];
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'radio',
          props: {
            dataKey: 'choice',
            label: 'Choice',
            options: [
              { label: 'A', value: 'a' },
              { label: 'B', value: 'b' },
            ],
            randomize: true,
          },
        },
        {
          componentFamily: 'layout',
          template: 'button',
          props: { text: 'Submit' },
        },
      ],
      shuffledContext('choice', shuffled),
      onNext,
    );
    await userEvent.click(screen.getByLabelText('A'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onNext).toHaveBeenCalledWith({
      choice: 'a',
      'choice:order': ['b', 'a'],
    });
  });

  it('does not include :order when radio has no randomize prop', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'radio',
          props: {
            dataKey: 'choice',
            label: 'Choice',
            options: [{ label: 'A', value: 'a' }],
          },
        },
        {
          componentFamily: 'layout',
          template: 'button',
          props: { text: 'Submit' },
        },
      ],
      {},
      onNext,
    );
    await userEvent.click(screen.getByLabelText('A'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onNext).toHaveBeenCalledWith({ choice: 'a' });
    expect(onNext).not.toHaveBeenCalledWith(
      expect.objectContaining({ 'choice:order': expect.anything() }),
    );
  });

  it('submits values AND :order when checkboxes has randomize:true', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    const shuffled = [
      { label: 'B', value: 'b' },
      { label: 'A', value: 'a' },
    ];
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'checkboxes',
          props: {
            dataKey: 'picks',
            label: 'Picks',
            options: [
              { label: 'A', value: 'a' },
              { label: 'B', value: 'b' },
            ],
            randomize: true,
          },
        },
        {
          componentFamily: 'layout',
          template: 'button',
          props: { text: 'Submit' },
        },
      ],
      shuffledContext('picks', shuffled),
      onNext,
    );
    await userEvent.click(screen.getByLabelText('A'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onNext).toHaveBeenCalledWith({
      picks: ['a'],
      'picks:order': ['b', 'a'],
    });
  });

  it('picks up new :order defaults when remounted with different shuffledOptions (loop iteration)', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    const components: FrameworkScreen['components'] = [
      {
        componentFamily: 'response',
        template: 'radio',
        props: {
          dataKey: 'choice',
          label: 'Choice',
          options: [
            { label: 'A', value: 'a' },
            { label: 'B', value: 'b' },
          ],
          randomize: true,
        },
      },
      {
        componentFamily: 'layout',
        template: 'button',
        props: { text: 'Submit' },
      },
    ];

    const { unmount } = render(
      <Screen
        screen={{ slug: 'test', components }}
        isLoading={false}
        onNext={onNext}
        context={shuffledContext('choice', [
          { label: 'B', value: 'b' },
          { label: 'A', value: 'a' },
        ])}
      />,
    );

    await userEvent.click(screen.getByLabelText('A'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onNext).toHaveBeenNthCalledWith(1, {
      choice: 'a',
      'choice:order': ['b', 'a'],
    });

    // Simulate key-based remount that Experiment.tsx triggers on loop iteration change
    unmount();
    render(
      <Screen
        screen={{ slug: 'test', components }}
        isLoading={false}
        onNext={onNext}
        context={shuffledContext('choice', [
          { label: 'A', value: 'a' },
          { label: 'B', value: 'b' },
        ])}
      />,
    );

    await userEvent.click(screen.getByLabelText('A'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onNext).toHaveBeenNthCalledWith(2, {
      choice: 'a',
      'choice:order': ['a', 'b'],
    });
  });
});

// ---------------------------------------------------------------------------
// Conditional nested inside for-each
// ---------------------------------------------------------------------------

describe('conditional inside for-each', () => {
  it('evaluates condition with foreachData when conditional is nested inside for-each', () => {
    renderScreen([
      {
        componentFamily: 'control',
        template: 'for-each',
        props: {
          id: 'loop',
          type: 'static',
          values: ['alpha', 'beta'],
          component: {
            componentFamily: 'control',
            template: 'conditional',
            props: {
              if: {
                type: 'simple',
                dataKey: '#loop.value',
                operator: 'eq',
                value: 'alpha',
              },
              then: {
                componentFamily: 'content',
                template: 'rich-text',
                props: { content: 'Only for alpha' },
              },
            },
          },
        },
      },
    ]);
    // Should appear exactly once: for the 'alpha' iteration, not 'beta'
    expect(screen.getByText('Only for alpha')).toBeInTheDocument();
    expect(screen.queryAllByText('Only for alpha')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Randomized for-each rendering
// ---------------------------------------------------------------------------

describe('randomized for-each rendering', () => {
  const randomizedForeach: FrameworkScreen['components'] = [
    {
      componentFamily: 'control',
      template: 'for-each',
      props: {
        id: 'sport-items',
        type: 'static',
        values: ['tennis', 'golf', 'squash'],
        randomized: true,
        component: {
          componentFamily: 'content',
          template: 'rich-text',
          props: { content: 'item:{{#sport-items.value}}' },
        },
      },
    },
  ];

  it('renders items in the order from screenData.shuffledForeachOrders', () => {
    renderScreen(randomizedForeach, {
      screenData: {
        shuffledForeachOrders: { 'sport-items': ['golf', 'squash', 'tennis'] },
      },
    });
    const rendered = screen.getAllByText(/^item:/).map((el) => el.textContent);
    expect(rendered).toEqual(['item:golf', 'item:squash', 'item:tennis']);
  });

  it('falls back to source order when no shuffled order is present', () => {
    renderScreen(randomizedForeach, {});
    const rendered = screen.getAllByText(/^item:/).map((el) => el.textContent);
    expect(rendered).toEqual(['item:tennis', 'item:golf', 'item:squash']);
  });
});

// ---------------------------------------------------------------------------
// For-each
// ---------------------------------------------------------------------------

describe('for-each', () => {
  const components: FrameworkScreen['components'] = [
    {
      componentFamily: 'response',
      template: 'checkboxes',
      props: {
        dataKey: 'selected-varieties',
        label: 'Select varieties',
        options: [
          { label: 'Variety 1', value: 'variety-1' },
          { label: 'Variety 2', value: 'variety-2' },
          { label: 'Variety 3', value: 'variety-3' },
        ],
      },
    },
    {
      componentFamily: 'control',
      template: 'for-each',
      props: {
        id: 'for-each-variety',
        type: 'dynamic',
        dataKey: '$selected-varieties',
        component: {
          componentFamily: 'layout',
          template: 'group',
          props: {
            name: 'variety-group-{{#for-each-variety.index}}',
            components: [
              {
                componentFamily: 'response',
                template: 'radio',
                props: {
                  label: 'Recommend {{#for-each-variety.value}}?',
                  dataKey: 'recommend-{{#for-each-variety.value}}',
                  options: [
                    { label: 'Yes', value: 'yes' },
                    { label: 'No', value: 'no' },
                  ],
                },
              },
            ],
          },
        },
      },
    },
    {
      componentFamily: 'layout',
      template: 'button',
      props: { text: 'Submit' },
    },
  ];

  it('renders a radio group for each selected checkbox item', async () => {
    renderScreen(components);
    await userEvent.click(screen.getByLabelText('Variety 1'));
    await userEvent.click(screen.getByLabelText('Variety 2'));
    expect(screen.getByText('Recommend variety-1?')).toBeInTheDocument();
    expect(screen.getByText('Recommend variety-2?')).toBeInTheDocument();
    expect(screen.queryByText('Recommend variety-3?')).not.toBeInTheDocument();
  });

  it('removes a radio group when its checkbox is deselected', async () => {
    renderScreen(components);
    await userEvent.click(screen.getByLabelText('Variety 1'));
    await userEvent.click(screen.getByLabelText('Variety 2'));
    await userEvent.click(screen.getByLabelText('Variety 1'));
    expect(screen.queryByText('Recommend variety-1?')).not.toBeInTheDocument();
    expect(screen.getByText('Recommend variety-2?')).toBeInTheDocument();
  });

  it('collects radio values for each foreach iteration on submit', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(components, {}, onNext);

    await userEvent.click(screen.getByLabelText('Variety 1'));
    await userEvent.click(screen.getByLabelText('Variety 2'));

    const [yesForVariety1, yesForVariety2] = screen.getAllByRole('radio', {
      name: 'Yes',
    });
    await userEvent.click(yesForVariety1);
    await userEvent.click(yesForVariety2);

    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith({
      'selected-varieties': ['variety-1', 'variety-2'],
      'recommend-variety-1': 'yes',
      'recommend-variety-2': 'yes',
    });
  });

  it('does not submit radio values for deselected checkbox items', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(components, {}, onNext);

    await userEvent.click(screen.getByLabelText('Variety 1'));
    await userEvent.click(screen.getByLabelText('Variety 2'));
    await userEvent.click(screen.getByLabelText('Variety 1'));

    const [yesForVariety2] = screen.getAllByRole('radio', { name: 'Yes' });
    await userEvent.click(yesForVariety2);

    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith({
      'selected-varieties': ['variety-2'],
      'recommend-variety-2': 'yes',
    });
    expect(onNext).not.toHaveBeenCalledWith(
      expect.objectContaining({ 'recommend-variety-1': expect.anything() }),
    );
  });
});

// ---------------------------------------------------------------------------
// Dynamic mount default values
// Fields inside a dynamic for-each have template keys that buildDefaultValues
// cannot pre-compute. Each Controller must carry its own defaultValue so that
// field.value is the correct empty state when the field first mounts.
// ---------------------------------------------------------------------------

describe('dynamic mount default values', () => {
  function makeForEachScreen(
    innerComponent: FrameworkScreen['components'][number],
  ): FrameworkScreen['components'] {
    return [
      {
        componentFamily: 'response',
        template: 'checkboxes',
        props: {
          dataKey: 'selected',
          label: 'Select items',
          options: [{ label: 'Item A', value: 'item-a' }],
        },
      },
      {
        componentFamily: 'control',
        template: 'for-each',
        props: {
          id: 'loop',
          type: 'dynamic',
          dataKey: '$selected',
          component: innerComponent,
        },
      },
      {
        componentFamily: 'layout',
        template: 'button',
        props: { text: 'Submit' },
      },
    ];
  }

  it('submits [] for checkboxes inside dynamic for-each when not interacted', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      makeForEachScreen({
        componentFamily: 'response',
        template: 'checkboxes',
        props: {
          dataKey: 'tags-{{#loop.value}}',
          label: 'Tags for {{#loop.value}}',
          options: [{ label: 'Tag X', value: 'tag-x' }],
          required: false,
        },
      }),
      {},
      onNext,
    );

    await userEvent.click(screen.getByLabelText('Item A'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({ 'tags-item-a': [] }),
    );
  });

  it('submits null for slider inside dynamic for-each when not interacted', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      makeForEachScreen({
        componentFamily: 'response',
        template: 'slider',
        props: {
          dataKey: 'rating-{{#loop.value}}',
          label: 'Rating for {{#loop.value}}',
          min: 0,
          max: 10,
          required: false,
        },
      }),
      {},
      onNext,
    );

    await userEvent.click(screen.getByLabelText('Item A'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({ 'rating-item-a': null }),
    );
  });

  it('submits false for single-checkbox inside dynamic for-each when not interacted', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      makeForEachScreen({
        componentFamily: 'response',
        template: 'single-checkbox',
        props: {
          dataKey: 'agree-{{#loop.value}}',
          label: 'Agree for {{#loop.value}}',
          defaultValue: false,
          required: false,
        },
      }),
      {},
      onNext,
    );

    await userEvent.click(screen.getByLabelText('Item A'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({ 'agree-item-a': false }),
    );
  });

  it('submits configured defaultValue for single-checkbox with defaultValue: true', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      makeForEachScreen({
        componentFamily: 'response',
        template: 'single-checkbox',
        props: {
          dataKey: 'agree-{{#loop.value}}',
          label: 'Agree for {{#loop.value}}',
          defaultValue: true,
        },
      }),
      {},
      onNext,
    );

    await userEvent.click(screen.getByLabelText('Item A'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({ 'agree-item-a': true }),
    );
  });

  it('submits "" for dropdown inside dynamic for-each when not interacted', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      makeForEachScreen({
        componentFamily: 'response',
        template: 'dropdown',
        props: {
          dataKey: 'category-{{#loop.value}}',
          label: 'Category for {{#loop.value}}',
          options: [{ label: 'Option 1', value: 'opt-1' }],
          required: false,
        },
      }),
      {},
      onNext,
    );

    await userEvent.click(screen.getByLabelText('Item A'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({ 'category-item-a': '' }),
    );
  });

  it('submits "" for likert-scale inside dynamic for-each when not interacted', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      makeForEachScreen({
        componentFamily: 'response',
        template: 'likert-scale',
        props: {
          dataKey: 'score-{{#loop.value}}',
          label: 'Score for {{#loop.value}}',
          options: [
            { label: 'Low', value: '1' },
            { label: 'High', value: '5' },
          ],
          required: false,
        },
      }),
      {},
      onNext,
    );

    await userEvent.click(screen.getByLabelText('Item A'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({ 'score-item-a': '' }),
    );
  });
});

// ---------------------------------------------------------------------------
// RenderComponent fall-through guard (issue #18)
// An unknown template within a known componentFamily must return null rather
// than crashing by falling through into the next outer case and accessing
// props that don't exist on the component type.
// ---------------------------------------------------------------------------

describe('RenderComponent unknown template', () => {
  it('does not crash when content has an unknown template', () => {
    expect(() =>
      renderScreen([
        {
          componentFamily: 'content',
          template: 'unknown-template' as any,
          props: {} as any,
        },
      ]),
    ).not.toThrow();
  });

  it('does not crash when response has an unknown template', () => {
    expect(() =>
      renderScreen([
        {
          componentFamily: 'response',
          template: 'unknown-template' as any,
          props: { dataKey: 'x' } as any,
        },
      ]),
    ).not.toThrow();
  });

  it('does not crash when layout has an unknown template', () => {
    expect(() =>
      renderScreen([
        {
          componentFamily: 'layout',
          template: 'unknown-template' as any,
          props: {} as any,
        },
      ]),
    ).not.toThrow();
  });

  it('does not crash when control has an unknown template', () => {
    expect(() =>
      renderScreen([
        {
          componentFamily: 'control',
          template: 'unknown-template' as any,
          props: {} as any,
        },
      ]),
    ).not.toThrow();
  });
});

describe('shared options (%name)', () => {
  it('renders radio options from sharedOptions when options is %name', () => {
    const sharedOptions = {
      'yes-no': [
        { label: 'Yes', value: 'yes' },
        { label: 'No', value: 'no' },
      ],
    };
    render(
      <Screen
        screen={{
          slug: 'test',
          components: [
            {
              componentFamily: 'response',
              template: 'radio',
              props: {
                dataKey: 'answer',
                label: 'Pick one',
                options: '%yes-no',
              },
            },
          ],
        }}
        isLoading={false}
        onNext={noop}
        context={{}}
        sharedOptions={sharedOptions}
      />,
    );
    expect(screen.getByText('Yes')).toBeInTheDocument();
    expect(screen.getByText('No')).toBeInTheDocument();
  });
});

describe('live context propagation (hoisted form.watch)', () => {
  it('answer piping updates rich-text as user types in a sibling field', async () => {
    renderScreen([
      {
        componentFamily: 'response',
        template: 'text-input',
        props: { dataKey: 'name', label: 'Name' },
      },
      {
        componentFamily: 'content',
        template: 'rich-text',
        props: { content: 'Hello {{$name}}!' },
      },
    ]);

    await userEvent.type(screen.getByLabelText('Name'), 'Ana');
    expect(screen.getByText('Hello Ana!')).toBeInTheDocument();
  });

  it('conditional inside a group toggles when a sibling field changes', async () => {
    renderScreen([
      {
        componentFamily: 'response',
        template: 'radio',
        props: {
          dataKey: 'show',
          label: 'Show?',
          options: [
            { label: 'Yes', value: 'yes' },
            { label: 'No', value: 'no' },
          ],
        },
      },
      {
        componentFamily: 'layout',
        template: 'group',
        props: {
          name: 'grp',
          components: [
            {
              componentFamily: 'control',
              template: 'conditional',
              props: {
                if: {
                  type: 'simple',
                  dataKey: '$show',
                  operator: 'eq',
                  value: 'yes',
                },
                then: {
                  componentFamily: 'content',
                  template: 'rich-text',
                  props: { content: 'Revealed!' },
                },
              },
            },
          ],
        },
      },
    ]);

    expect(screen.queryByText('Revealed!')).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Yes'));
    expect(screen.getByText('Revealed!')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('No'));
    expect(screen.queryByText('Revealed!')).not.toBeInTheDocument();
  });
});

describe('submit error display', () => {
  beforeEach(() => {
    useExperimentStore.setState({ step: null, isLoading: false, error: null });
  });

  it('renders an alert when the store has an error', () => {
    useExperimentStore.setState({
      error: 'Something went wrong while saving your answer. Please try again.',
    });
    renderScreen([]);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Something went wrong while saving your answer. Please try again.',
    );
  });

  it('does not render an alert when error is null', () => {
    renderScreen([]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('participant submits what the config allows (#119)', () => {
  const submitButton = {
    componentFamily: 'layout',
    template: 'button',
    props: { text: 'Submit' },
  } as const;

  it('blocks an untouched required numeric-input instead of recording 0', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'numeric-input',
          props: { dataKey: 'age', label: 'Age' },
        },
        submitButton,
      ],
      {},
      onNext,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).not.toHaveBeenCalled();
    expect(screen.getByText('This field is required')).toBeInTheDocument();
  });

  it('lets an optional numeric-input be cleared and submits null', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'numeric-input',
          props: { dataKey: 'age', label: 'Age', required: false },
        },
        submitButton,
      ],
      {},
      onNext,
    );

    await userEvent.type(screen.getByLabelText('Age'), '5');
    await userEvent.clear(screen.getByLabelText('Age'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith({ age: null });
  });

  it('submits an optional text-input left empty despite minLength and pattern', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'text-input',
          props: {
            dataKey: 'code',
            label: 'Code',
            required: false,
            minLength: { value: 3 },
            pattern: { value: '^[A-Z]+$' },
          },
        },
        submitButton,
      ],
      {},
      onNext,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith({ code: '' });
  });

  it('still validates an optional text-input once something is typed', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'text-input',
          props: {
            dataKey: 'code',
            label: 'Code',
            required: false,
            minLength: { value: 3 },
          },
        },
        submitButton,
      ],
      {},
      onNext,
    );

    await userEvent.type(screen.getByLabelText('Code'), 'ab');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).not.toHaveBeenCalled();
    expect(
      screen.getByText('Must be at least 3 characters'),
    ).toBeInTheDocument();
  });

  it('renders and submits a screen whose pattern is not a valid regex', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'text-input',
          props: { dataKey: 'code', label: 'Code', pattern: { value: '(' } },
        },
        submitButton,
      ],
      {},
      onNext,
    );

    await userEvent.type(screen.getByLabelText('Code'), 'anything');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith({ code: 'anything' });
    warn.mockRestore();
  });

  it('keys a randomized for-each item by its source index, not its shown position', async () => {
    const onNext = vi.fn().mockResolvedValue(undefined);
    renderScreen(
      [
        {
          componentFamily: 'control',
          template: 'for-each',
          props: {
            id: 'f',
            type: 'static',
            values: ['a', 'b', 'c'],
            randomized: true,
            component: {
              componentFamily: 'response',
              template: 'text-input',
              props: {
                dataKey: 'ans_{{#f.index}}',
                label: 'Item {{#f.value}}',
                required: false,
              },
            },
          },
        },
        submitButton,
      ],
      { screenData: { shuffledForeachOrders: { f: ['c', 'a', 'b'] } } },
      onNext,
    );

    await userEvent.type(screen.getByLabelText('Item c'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(onNext).toHaveBeenCalledWith({
      ans_0: '',
      ans_1: '',
      ans_2: 'x',
      'f:order': ['c', 'a', 'b'],
    });
  });

  it('pipes a [[key]] errorMessage through the study dictionary', async () => {
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'text-input',
          props: {
            dataKey: 'name',
            label: 'Name',
            errorMessage: '[[errors.name]]',
          },
        },
        submitButton,
      ],
      { messages: { 'errors.name': 'Ingresá tu nombre' } },
    );

    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(screen.getByText('Ingresá tu nombre')).toBeInTheDocument();
  });

  it('localizes built-in validation messages from the study dictionary', async () => {
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'text-input',
          props: { dataKey: 'name', label: 'Name' },
        },
        {
          componentFamily: 'response',
          template: 'text-input',
          props: {
            dataKey: 'code',
            label: 'Code',
            required: false,
            minLength: { value: 3 },
          },
        },
        submitButton,
      ],
      {
        messages: {
          'validation.required': 'Campo obligatorio',
          'validation.minLength': 'Mínimo {value} caracteres',
        },
      },
    );

    await userEvent.type(screen.getByLabelText('Code'), 'ab');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));

    expect(screen.getByText('Campo obligatorio')).toBeInTheDocument();
    expect(screen.getByText('Mínimo 3 caracteres')).toBeInTheDocument();
  });

  it('localizes the default button text and dropdown placeholder', () => {
    renderScreen(
      [
        {
          componentFamily: 'response',
          template: 'dropdown',
          props: {
            dataKey: 'pick',
            label: 'Pick',
            options: [{ label: 'A', value: 'a' }],
          },
        },
        { componentFamily: 'layout', template: 'button', props: {} },
      ],
      { messages: { 'ui.continue': 'Continuar', 'ui.selectOne': 'Elegí una' } },
    );

    expect(
      screen.getByRole('button', { name: 'Continuar' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Elegí una')).toBeInTheDocument();
  });

  it('keeps English defaults for a study without a dictionary', () => {
    renderScreen([
      {
        componentFamily: 'response',
        template: 'dropdown',
        props: {
          dataKey: 'pick',
          label: 'Pick',
          options: [{ label: 'A', value: 'a' }],
        },
      },
      { componentFamily: 'layout', template: 'button', props: {} },
    ]);

    expect(
      screen.getByRole('button', { name: 'Continue' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Select one')).toBeInTheDocument();
  });
});

describe('minimum duration', () => {
  const tooFast = '¡Qué velocidad! Leé el argumento completo ;)';
  const components: FrameworkScreen['components'] = [
    {
      componentFamily: 'response',
      template: 'text-input',
      props: { dataKey: 'name', label: 'Name', required: false },
    },
    { componentFamily: 'layout', template: 'button', props: {} },
  ];

  function renderTimed(
    minDuration: FrameworkScreen['minDuration'],
    context = {},
    onNext = noop,
  ) {
    return render(
      <Screen
        screen={{ slug: 'argument', components, minDuration }}
        isLoading={false}
        onNext={onNext}
        context={context}
      />,
    );
  }

  // Only the clock is faked: the rule reads elapsed time, and user-event
  // still needs real timers to dispatch.
  const user = userEvent;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the participant and their answers on the screen when submitted early', async () => {
    renderTimed({ ms: 3000, message: tooFast });

    await user.type(screen.getByLabelText('Name'), 'Ada');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(noop).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(tooFast);
    expect(screen.getByLabelText('Name')).toHaveValue('Ada');
  });

  it('advances with the answers once the duration has passed', async () => {
    renderTimed({ ms: 3000, message: tooFast });

    await user.type(screen.getByLabelText('Name'), 'Ada');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(noop).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(3000));
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(noop).toHaveBeenCalledTimes(1);
    expect(noop).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ada' }));
  });

  it('starts the clock again for a new screen', async () => {
    const first = renderTimed({ ms: 3000, message: tooFast });
    act(() => vi.advanceTimersByTime(5000));
    first.unmount();

    renderTimed({ ms: 3000, message: tooFast });
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(noop).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(tooFast);
  });

  it('resolves [[key]] and {{ }} in the message', async () => {
    renderTimed(
      { ms: 3000, message: '[[tooFast]] {{$name}}' },
      { messages: { tooFast } },
    );

    await user.type(screen.getByLabelText('Name'), 'Ada');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(screen.getByRole('alert')).toHaveTextContent(`${tooFast} Ada`);
  });

  it('falls back to the built-in message, localized by the study', async () => {
    renderTimed(
      { ms: 3000 },
      { messages: { 'validation.minDuration': 'Esperá un momento' } },
    );

    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Esperá un momento');
  });

  it('falls back to the English built-in message without a dictionary', async () => {
    renderTimed({ ms: 3000 });

    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Please take a moment to read this screen before continuing',
    );
  });

  it('does not block a screen without a minimum duration', async () => {
    renderTimed(undefined);

    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(noop).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
