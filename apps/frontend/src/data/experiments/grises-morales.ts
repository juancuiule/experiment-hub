import { ExperimentFlow } from '@experiment-hub/engine/types';
import { FrameworkEdge } from '@experiment-hub/engine/edges';
import { FrameworkNode } from '@experiment-hub/engine/nodes';
import { ScreenComponent } from '@experiment-hub/engine/components';
import { FrameworkScreen } from '@experiment-hub/engine/screen';

// Port of EGLC "El dilema de los argumentos" (experimento-grises-morales).
// Each participant sees the five dilemas in random order. Each dilema gets one
// treatment from a shuffled deck (two "balanceado", one of each other kind) and
// shows two arguments chosen by that treatment and the participant's first
// opinion, before asking for the opinion again.

type TipoArgumento = 'pro' | 'contra' | 'definicion';

type Argumento = { id: number; text: string; type: TipoArgumento };

type Dilema = {
  id: number;
  title: string;
  text: string;
  argumentos: Argumento[];
};

const DILEMAS: Dilema[] = [
  {
    id: 1,
    text: 'La oferta y demanda de trabajo sexual debería ser legal.',
    title: 'trabajo sexual',
    argumentos: [
      {
        id: 1,
        text: 'Legalizar el trabajo sexual mejoraría la seguridad y la salud de las personas que lo ofrecen.',
        type: 'pro',
      },
      {
        id: 2,
        text: 'La legalización ayudaría a combatir el tráfico de personas y el trabajo sexual esclavo.',
        type: 'pro',
      },
      {
        id: 3,
        text: 'Con la legalización, las personas que se dedican al trabajo sexual pero quieren abandonarlo tendrían menos incentivos y oportunidades para hacerlo.',
        type: 'contra',
      },
      {
        id: 4,
        text: 'El trabajo sexual alimentaría el sistema prostituyente que somete las personas a través de la explotación sexual.',
        type: 'contra',
      },
      {
        id: 5,
        text: 'La prostitución es la práctica de mantener relaciones sexuales con otras personas a cambio de dinero u otros beneficios económicos.',
        type: 'definicion',
      },
      {
        id: 6,
        text: 'En la antigüedad la prostitución fue una actividad habitual en la vida cotidiana de muchas ciudades, particularmente en zonas portuarias.',
        type: 'definicion',
      },
    ],
  },
  {
    id: 2,
    text: 'Todas las personas deberían ser veganas.',
    title: 'veganismo',
    argumentos: [
      {
        id: 7,
        text: 'El veganismo como norma disminuiría significativamente la probabilidad de que los humanos se contagien de patógenos originados en animales, disminuyendo el riesgo de pandemias.',
        type: 'pro',
      },
      {
        id: 8,
        text: 'Una humanidad vegana reduciría notablemente el sufrimiento y sacrificio evitables de millones de animales.',
        type: 'pro',
      },
      {
        id: 9,
        text: 'El veganismo no sería viable en la práctica, fundamentalmente para las sociedades y personas menos privilegiadas económicamente.',
        type: 'contra',
      },
      {
        id: 10,
        text: 'En muchos países el consumo de diferentes animales es parte esencial de su gastronomía. Eliminar esta posibilidad atentaría contra su identidad cultural y tradición.',
        type: 'contra',
      },
      {
        id: 11,
        text: 'El vegetarianismo rechaza el consumo de carne pero acepta el consumo de otros productos de origen animal, como leche, huevos y queso.',
        type: 'definicion',
      },
      {
        id: 12,
        text: 'A diferencia del vegetarianismo, el veganismo no acepta el consumo de ningùn tipo de producto o servicio de origen animal.',
        type: 'definicion',
      },
    ],
  },
  {
    id: 3,
    text: 'La donación de órganos de personas fallecidas debería ser obligatoria.',
    title: 'donación organos',
    argumentos: [
      {
        id: 13,
        text: 'La donación obligatoria aumentaría la cantidad de órganos disponibles, lo cual salvaría muchas vidas y mejoraría la calidad de otras tantas.',
        type: 'pro',
      },
      {
        id: 14,
        text: 'La donación obligatoria no tiene impactos negativos para los familiares ni allegados de la persona fallecida.',
        type: 'pro',
      },
      {
        id: 15,
        text: 'Existen estrategias para aumentar las donaciones sin que sea obligatorio. Por ejemplo, haciendo que todos sean por defecto donantes pero tengan la opción de dejar de serlo.',
        type: 'contra',
      },
      {
        id: 16,
        text: 'A pesar de los múltiples beneficios que traería, es inmoral obligar a las personas a salvar otras vidas.',
        type: 'contra',
      },
      {
        id: 17,
        text: 'La donación toma órganos y tejidos sanos de una persona para trasplantarlos en otras. Estos pueden incluir tanto órganos internos (riñones, corazón, hígado) como piel, hueso o córnea.',
        type: 'definicion',
      },
      {
        id: 18,
        text: 'Si bien la mayoría de las donaciones se producen luego de que la persona ha fallecido, algunos tejidos y órganos (como el riñón) pueden donarse voluntariamente mientras el donante está vivo.',
        type: 'definicion',
      },
    ],
  },
  {
    id: 4,
    text: 'No debería haber ningún límite hacia la libertad de expresión.',
    title: 'libertad de expresión',
    argumentos: [
      {
        id: 19,
        text: 'La libre expresión permite dialogar acerca de qué ideas resultan positivas y cuáles no. La mejor forma de garantizar esto de manera democrática es que toda persona pueda expresar libremente lo que piensa.',
        type: 'pro',
      },
      {
        id: 20,
        text: 'No es posible establecer de manera objetiva el límite entre lo que se debería poder decir y aquello que no. Regular la libre expresión de las ideas puede llevar a la censura y a la opresión de personas o grupos.',
        type: 'pro',
      },
      {
        id: 21,
        text: 'Algunas ideas pueden resultar ofensivas y generar daño psicológico en otras personas. Así como la violencia física es condenada por ley, también debe condenarse la violencia verbal o discursiva.',
        type: 'contra',
      },
      {
        id: 22,
        text: 'Las ideas que promueven el odio y la violencia, así sean sólo palabras, pueden generar o desencadenar violencia física entre personas o grupos de personas.',
        type: 'contra',
      },
      {
        id: 23,
        text: 'La libertad de expresión es un principio que sostiene que los individuos deben tener licencia para articular cualquier opinión o idea.',
        type: 'definicion',
      },
      {
        id: 24,
        text: 'El concepto de “libertad de expresión” se remonta a, por lo menos, finales del siglo VI A.C.',
        type: 'definicion',
      },
    ],
  },
  {
    id: 5,
    text: 'La circuncisión de bebés por motivos religiosos debería prohibirse.',
    title: 'circuncisión',
    argumentos: [
      {
        id: 25,
        text: 'Es una intervención quirúrgica no indispensable realizada sin consentimiento del paciente y por lo tanto es inaceptable.',
        type: 'pro',
      },
      {
        id: 26,
        text: 'Las familias no deben obligar a sus hijos a tener una marca física irreversible que indica la afiliación a una religión particular.',
        type: 'pro',
      },
      {
        id: 27,
        text: 'Es una práctica milenaria que no tiene ningún riesgo para la integridad física de las personas. Prohibirla es un acto de discriminación religiosa.',
        type: 'contra',
      },
      {
        id: 28,
        text: 'La prohibición no serviría para detener la práctica y sólo se lograría que se realice en condiciones menos higiénicas y seguras que las actuales.',
        type: 'contra',
      },
      {
        id: 29,
        text: 'La circuncisión es un procedimiento que consiste en cortar la piel que cubre la cabeza del pene.',
        type: 'definicion',
      },
      {
        id: 30,
        text: 'La circuncisión es una práctica común en algunas religiones, como es el caso de musulmanes y judíos.',
        type: 'definicion',
      },
    ],
  },
];

const TIPOS = [
  'tendencioso_a_favor',
  'tendencioso_en_contra',
  'balanceado',
  'balanceado',
  'placebo',
];

// Every dilema has exactly two arguments of each type, so the original's
// "take 2 of the shuffled pro arguments" is the whole pro list in random order,
// which a randomized loop over that list reproduces. "Balanceado" shows one
// random pro and one random contra in random order: a fork picks one of the
// four pro/contra pairs, then a randomized loop shows the pair.
const ofType = (dilema: Dilema, type: TipoArgumento) =>
  dilema.argumentos.filter((a) => a.type === type);

const PARES_BALANCEADOS = [0, 1, 2, 3];

const dilemaItems = DILEMAS.map((dilema) => {
  const pro = ofType(dilema, 'pro');
  const contra = ofType(dilema, 'contra');
  return {
    id: dilema.id,
    title: dilema.title,
    text: dilema.text,
    pro,
    contra,
    definicion: ofType(dilema, 'definicion'),
    balanceados: pro.flatMap((p) => contra.map((c) => [p, c])),
  };
});

const DILEMA = '@loop-dilemas.value';
const TIPO = '$$asignacion.tipos.{{@loop-dilemas.index}}';
const PRE_ACEPTABILIDAD =
  '$$loop-dilemas.{{@loop-dilemas.value.id}}.dilema.pre.aceptabilidad';

// The original treats < 45 as "not acceptable", > 55 as "acceptable" and the
// band in between as undecided; sliders move in whole steps.
const noAceptable = {
  type: 'simple',
  dataKey: PRE_ACEPTABILIDAD,
  operator: 'lt',
  value: 45,
} as const;
const aceptable = {
  type: 'simple',
  dataKey: PRE_ACEPTABILIDAD,
  operator: 'gt',
  value: 55,
} as const;
const tipoEs = (tipo: string) =>
  ({ type: 'simple', dataKey: TIPO, operator: 'eq', value: tipo }) as const;

// One loop (and one screen) per argument set a dilema can show.
const conjuntos = [
  { id: 'definicion', fuente: `${DILEMA}.definicion` },
  { id: 'pro', fuente: `${DILEMA}.pro` },
  { id: 'contra', fuente: `${DILEMA}.contra` },
  ...PARES_BALANCEADOS.map((i) => ({
    id: `balanceado-${i + 1}`,
    fuente: `${DILEMA}.balanceados.${i}`,
  })),
];

// The runtime resolves a dynamic loop's dataKey with any prefix (nested loops
// read their parent's item through @), but the type only admits $$. The engine's
// own nested-loop spec casts the same way.
const argumentosLoop = ({
  id,
  fuente,
}: (typeof conjuntos)[number]): FrameworkNode => ({
  id: `args-${id}`,
  type: 'loop',
  props: {
    type: 'dynamic',
    dataKey: fuente as `$$${string}`,
    randomized: true,
    itemKey: 'id',
  },
});

const opinionSliders: ScreenComponent[] = [
  {
    componentFamily: 'response',
    template: 'slider',
    props: {
      label: '¿Cuán de acuerdo estás?',
      dataKey: 'aceptabilidad',
      min: 0,
      max: 100,
      minLabel: 'Nada',
      maxLabel: 'Mucho',
    },
  },
  {
    componentFamily: 'response',
    template: 'slider',
    props: {
      label: '¿Cuánto confiás en tu respuesta?',
      dataKey: 'confianza',
      min: 0,
      max: 100,
      minLabel: 'Nada',
      maxLabel: 'Mucho',
    },
  },
];

const buttonByIndex = (
  index: number,
  whenIndex: string,
  otherwise: string,
): ScreenComponent => ({
  componentFamily: 'control',
  template: 'conditional',
  props: {
    if: {
      type: 'simple',
      dataKey: '@loop-dilemas.index',
      operator: 'eq',
      value: index,
    },
    then: {
      componentFamily: 'layout',
      template: 'button',
      props: { text: whenIndex },
    },
    else: {
      componentFamily: 'layout',
      template: 'button',
      props: { text: otherwise },
    },
  },
});

const argumentoScreen = (conjunto: string): FrameworkScreen => {
  const loop = `@args-${conjunto}` as const;
  return {
    slug: `argumento-${conjunto}`,
    components: [
      {
        componentFamily: 'control',
        template: 'conditional',
        props: {
          if: {
            type: 'simple',
            dataKey: `${loop}.index`,
            operator: 'eq',
            value: 0,
          },
          then: {
            componentFamily: 'content',
            template: 'rich-text',
            props: { content: '**1.**' },
          },
          else: {
            componentFamily: 'content',
            template: 'rich-text',
            props: { content: '**2.**' },
          },
        },
      },
      {
        componentFamily: 'content',
        template: 'rich-text',
        props: { content: `> {{${loop}.value.text}}` },
      },
      {
        componentFamily: 'response',
        template: 'radio',
        props: {
          label:
            conjunto === 'definicion'
              ? '¿Qué tan válida te parece esta afirmación?'
              : '¿Qué tan válido te parece este argumento?',
          dataKey: 'acuerdo',
          direction: 'horizontal',
          errorMessage: 'Falta responder alguna consigna',
          options: '%escala-validez',
        },
      },
      {
        componentFamily: 'layout',
        template: 'button',
        props: { text: 'Continuar' },
      },
    ],
  };
};

const humildadMoral = [
  'Suelo tener pensamientos contradictorios',
  'Me siento conflictuado con respecto a muchos temas',
  'Suelo ver tanto el lado positivo como el negativo de las cosas',
  'Suelo sentir que ambos lados de una discusión me convencen',
  'Suelo encontrarle los pros y las contras a todo',
  'Tengo sentimientos encontrados sobre muchos temas',
  'Lo que pienso y lo que siento no suelen estar de acuerdo',
  'Cuando pienso sobre un tema, suelo sentir que cambio de un lado al otro',
  'Suelo tener simultáneamente sentimientos positivos y negativos.',
  'Suelo sentir que lo que siento y lo que pienso están en conflicto cuando pienso sobre un tema ',
];

const escalaHumildad = [
  { value: '1', label: 'No estoy de acuerdo' },
  { value: '2' },
  { value: '3', label: 'Ni de acuerdo ni en desacuerdo' },
  { value: '4' },
  { value: '5', label: 'Estoy de acuerdo' },
];

const nodes: FrameworkNode[] = [
  { id: 'start', type: 'start' },
  { id: 'screen-terms', type: 'screen', props: { slug: 'terms' } },
  { id: 'screen-intro', type: 'screen', props: { slug: 'intro' } },
  {
    id: 'asignacion',
    type: 'compute',
    props: {
      name: 'Asignación de tratamientos',
      description:
        'El dilema presentado en la posición i recibe el tratamiento tipos[i].',
      computations: [
        {
          outputKey: 'tipos',
          formula: { type: 'sample', input: TIPOS, n: TIPOS.length },
        },
      ],
    },
  },
  {
    id: 'loop-dilemas',
    type: 'loop',
    props: {
      type: 'static',
      values: dilemaItems,
      randomized: true,
      itemKey: 'id',
      stepper: { label: 'Dilema {index} de {total}', style: 'continuous' },
    },
  },
  { id: 'dilema', type: 'path', props: { name: 'Dilema' } },
  { id: 'pre', type: 'screen', props: { slug: 'pre' } },
  {
    id: 'seleccion-argumentos',
    type: 'branch',
    props: {
      name: 'Selección de argumentos',
      description:
        'Placebo muestra definiciones; balanceado un pro y un contra. Los tendenciosos refuerzan (a favor) o desafían (en contra) la opinión previa; con una opinión intermedia (45 a 55) muestran pro o contra al azar.',
      branches: [
        { id: 'placebo', name: 'Placebo', config: tipoEs('placebo') },
        { id: 'balanceado', name: 'Balanceado', config: tipoEs('balanceado') },
        {
          id: 'pro',
          name: 'Argumentos pro',
          config: {
            type: 'or',
            conditions: [
              {
                type: 'and',
                conditions: [tipoEs('tendencioso_a_favor'), aceptable],
              },
              {
                type: 'and',
                conditions: [tipoEs('tendencioso_en_contra'), noAceptable],
              },
            ],
          },
        },
        {
          id: 'contra',
          name: 'Argumentos contra',
          config: {
            type: 'or',
            conditions: [
              {
                type: 'and',
                conditions: [tipoEs('tendencioso_a_favor'), noAceptable],
              },
              {
                type: 'and',
                conditions: [tipoEs('tendencioso_en_contra'), aceptable],
              },
            ],
          },
        },
      ],
    },
  },
  {
    id: 'tendencioso-intermedio',
    type: 'fork',
    props: {
      name: 'Tendencioso con opinión intermedia',
      forks: [
        { id: 'pro', name: 'Argumentos pro', weight: 1 },
        { id: 'contra', name: 'Argumentos contra', weight: 1 },
      ],
    },
  },
  {
    id: 'par-balanceado',
    type: 'fork',
    props: {
      name: 'Par balanceado',
      forks: PARES_BALANCEADOS.map((i) => ({
        id: `par-${i + 1}`,
        name: `Par pro/contra ${i + 1}`,
        weight: 1,
      })),
    },
  },
  ...conjuntos.flatMap((conjunto): FrameworkNode[] => [
    argumentosLoop(conjunto),
    {
      id: `argumento-${conjunto.id}`,
      type: 'screen',
      props: { slug: `argumento-${conjunto.id}` },
    },
  ]),
  { id: 'post', type: 'screen', props: { slug: 'post' } },
  { id: 'screen-regressors', type: 'screen', props: { slug: 'regressors' } },
  {
    id: 'checkpoint-respuestas',
    type: 'checkpoint',
    props: { name: 'respuestas' },
  },
  { id: 'screen-thanks', type: 'screen', props: { slug: 'thanks' } },
  { id: 'end', type: 'end' },
];

const edges: FrameworkEdge[] = [
  { type: 'sequential', from: 'start', to: 'screen-terms' },
  { type: 'sequential', from: 'screen-terms', to: 'screen-intro' },
  { type: 'sequential', from: 'screen-intro', to: 'asignacion' },
  { type: 'sequential', from: 'asignacion', to: 'loop-dilemas' },
  { type: 'loop-template', from: 'loop-dilemas', to: 'dilema' },
  { type: 'path-contains', from: 'dilema', to: 'pre', order: 0 },
  {
    type: 'path-contains',
    from: 'dilema',
    to: 'seleccion-argumentos',
    order: 1,
  },
  { type: 'path-contains', from: 'dilema', to: 'post', order: 2 },
  {
    type: 'branch-condition',
    from: 'seleccion-argumentos.placebo',
    to: 'args-definicion',
  },
  {
    type: 'branch-condition',
    from: 'seleccion-argumentos.balanceado',
    to: 'par-balanceado',
  },
  {
    type: 'branch-condition',
    from: 'seleccion-argumentos.pro',
    to: 'args-pro',
  },
  {
    type: 'branch-condition',
    from: 'seleccion-argumentos.contra',
    to: 'args-contra',
  },
  {
    type: 'branch-default',
    from: 'seleccion-argumentos',
    to: 'tendencioso-intermedio',
  },
  { type: 'fork-edge', from: 'tendencioso-intermedio.pro', to: 'args-pro' },
  {
    type: 'fork-edge',
    from: 'tendencioso-intermedio.contra',
    to: 'args-contra',
  },
  ...PARES_BALANCEADOS.map(
    (i): FrameworkEdge => ({
      type: 'fork-edge',
      from: `par-balanceado.par-${i + 1}`,
      to: `args-balanceado-${i + 1}`,
    }),
  ),
  ...conjuntos.map(
    ({ id }): FrameworkEdge => ({
      type: 'loop-template',
      from: `args-${id}`,
      to: `argumento-${id}`,
    }),
  ),
  { type: 'sequential', from: 'loop-dilemas', to: 'screen-regressors' },
  {
    type: 'sequential',
    from: 'screen-regressors',
    to: 'checkpoint-respuestas',
  },
  { type: 'sequential', from: 'checkpoint-respuestas', to: 'screen-thanks' },
  { type: 'sequential', from: 'screen-thanks', to: 'end' },
];

const screens: FrameworkScreen[] = [
  {
    slug: 'terms',
    components: [
      {
        componentFamily: 'content',
        template: 'rich-text',
        props: {
          content: [
            '# Antes de empezar',
            'El objetivo de esta investigación es estudiar cómo formamos nuestras opiniones y confianza sobre temas polémicos que nos afectan como sociedad.',
            'La duración total es de unos 10 minutos, tu participación es absolutamente voluntaria y puede finalizar cuando lo desees. No esperamos ningún tipo de inconveniente o riesgo por participar. Los datos de identidad son confidenciales, están anonimizados y encriptados y serán usados exclusivamente para investigación. Al finalizar, te contamos un poco más acerca de esta investigación.',
            'Este experimento es parte de un estudio que estamos haciendo en colaboración con el [Laboratorio de Neurociencia](https://www.utdt.edu/ver_contenido.php?id_contenido=10518&id_item_menu=20132) de la Universidad Torcuato Di Tella. Si tenés cualquier tipo de duda, nos mandás un mail a [labs@elgatoylacaja.com](mailto:labs@elgatoylacaja.com). Si la pregunta nos excede, o querés hacer otro tipo de comentario, podés contactarte con el Comité de Ética en Investigación, Centro de Educación Médica e Investigaciones Clínicas “Norberto Quirno”. Hospital Universitario sede Saavedra, Av. Galván 4102. Ciudad de Buenos Aires, (C1425DQK) - República Argentina. Tel: 5299-0100, interno 2879.',
            'Apenas esté el análisis de estos datos vamos a publicar los resultados en [elgatoylacaja.com/investigacion](https://beta.elgatoylacaja.com/investigacion) para conversar sobre lo que aprendimos gracias a tu participación.',
          ].join('\n\n'),
        },
      },
      {
        componentFamily: 'layout',
        template: 'button',
        props: { text: 'Ingresá' },
      },
    ],
  },
  {
    slug: 'intro',
    components: [
      {
        componentFamily: 'content',
        template: 'rich-text',
        props: {
          content:
            '## A continuación te vamos a mostrar 6 dilemas junto a distintas afirmaciones o argumentos relacionados, y hacerte algunas preguntas.\n\n**TIP:** Mové el circulo dentro de la escala para indicar tu respuesta.',
        },
      },
      {
        componentFamily: 'content',
        template: 'image',
        props: {
          url: 'https://investigacion.elgatoylacaja.com/el-dilema-de-los-argumentos/slider_desktop.gif',
          alt: 'gif instructivo slider sin posición inicial',
        },
      },
      {
        componentFamily: 'layout',
        template: 'button',
        props: { text: 'Empezar' },
      },
    ],
  },
  {
    slug: 'pre',
    components: [
      {
        componentFamily: 'content',
        template: 'rich-text',
        props: { content: `## {{${DILEMA}.text}}` },
      },
      ...opinionSliders,
      buttonByIndex(0, 'Continuar', 'Leer argumentos'),
    ],
  },
  ...conjuntos.map(({ id }) => argumentoScreen(id)),
  {
    slug: 'post',
    components: [
      {
        componentFamily: 'content',
        template: 'rich-text',
        props: {
          content: `## ¿Y ahora qué pensás?\n\n{{${DILEMA}.text}}`,
        },
      },
      ...opinionSliders,
      buttonByIndex(DILEMAS.length - 1, 'Continuar', 'Siguiente dilema'),
    ],
  },
  {
    slug: 'regressors',
    components: [
      {
        componentFamily: 'content',
        template: 'rich-text',
        props: { content: '# ¡Esto último y terminamos!' },
      },
      ...humildadMoral.map(
        (texto, i): ScreenComponent => ({
          componentFamily: 'response',
          template: 'likert-scale',
          props: {
            label: texto,
            dataKey: `humildad_${i + 1}`,
            options: escalaHumildad,
            errorMessage: 'Falta responder alguna consigna',
          },
        }),
      ),
      {
        componentFamily: 'response',
        template: 'numeric-input',
        props: {
          label: 'Edad',
          dataKey: 'edad',
          placeholder: '30',
          min: 0,
          max: 99,
          errorMessage: 'Este campo es requerido',
        },
      },
      {
        componentFamily: 'response',
        template: 'dropdown',
        props: {
          label: 'Género:',
          dataKey: 'genero',
          options: '%generos',
          errorMessage: 'Falta responder alguna consigna',
        },
      },
      {
        componentFamily: 'response',
        template: 'dropdown',
        props: {
          label: 'Nivel educativo:',
          dataKey: 'nivel_educativo',
          options: '%niveles-educativos',
          errorMessage: 'Falta responder alguna consigna',
        },
      },
      {
        componentFamily: 'layout',
        template: 'button',
        props: { text: 'Continuar' },
      },
    ],
  },
  {
    slug: 'thanks',
    components: [
      {
        componentFamily: 'content',
        template: 'rich-text',
        props: {
          content: [
            '# ¡Gracias por participar!',
            'Ahora que ya terminaste podemos contarte, estamos investigando cómo las personas modificamos nuestras opiniones cuando nos encontramos con diferentes argumentos.',
            '¿Qué estrategia es más efectiva para inducir cambios de opinión?',
            '¿Será que muchos argumentos en contra de nuestra posición nos atrincheran más en lo que ya pensábamos?',
            '¿Pueden los argumentos balanceados ayudarnos a promover posiciones menos extremas?',
            'Estas son algunas de las preguntas que necesitamos explorar para entender mejor el impacto que la polarización está teniendo en nuestras sociedades, y diseñar estrategias efectivas para remediarlo.',
            'Ayudás un montón compartiendo. Cuantas más personas participen, más informativos serán los resultados.',
            '### Seamos un montón haciendo ciencia colectiva **para tratar de entendernos un poquito mejor.**',
            '## ¿Ya hiciste estos?',
            '**[Tu personalidad en 5 dimensiones](https://investigacion.elgatoylacaja.com/personalidad/)**  \nEl test que parece cuestionario de revista pero está científicamente validado.',
            "**[Quizás, quizás, quizás](https://investigacion.elgatoylacaja.com/quizas/)**  \n¿Es tu 'tal vez' mi 'quizás'? Puede ser, y estamos haciendo un experimento para averiguarlo.",
          ].join('\n\n'),
        },
      },
    ],
  },
];

const grisesMorales: ExperimentFlow = {
  nodes,
  edges,
  screens,
  options: {
    'escala-validez': [
      { label: 'Nada', value: 'nada' },
      { label: 'Poco', value: 'poco' },
      { label: 'Bastante', value: 'bastante' },
      { label: 'Totalmente', value: 'totalmente' },
    ],
    generos: [
      { label: 'Mujer', value: 'mujer' },
      { label: 'Varón', value: 'varon' },
      { label: 'No binario', value: 'no-bin' },
      { label: 'Género Fluido', value: 'gen-fluido' },
      {
        label: 'Ninguna de estas opciones me identifica',
        value: 'no-identifica',
      },
      { label: 'Prefiero no decirlo', value: 'no-decirlo' },
    ],
    'niveles-educativos': [
      { label: 'Primario Incompleto', value: 'primario-incompleto' },
      { label: 'Primario Completo', value: 'primario-completo' },
      { label: 'Secundario Incompleto', value: 'secundario-incompleto' },
      { label: 'Secundario Completo', value: 'secundario-completo' },
      {
        label: 'Universidad / Terciario Incompleto',
        value: 'universidad-terciario-incompleto',
      },
      { label: 'Terciario Completo', value: 'terciario-completo' },
      { label: 'Universidad Completa', value: 'universidad-completa' },
      { label: 'Posgrado Completo', value: 'posgrado-completo' },
    ],
  },
};

export default grisesMorales;
