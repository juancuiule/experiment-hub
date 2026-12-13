import { expect, Page } from '@playwright/test';
import { test } from './fixture';

// Smoke walk of the grises-morales port (EGLC "El dilema de los argumentos"):
// five dilemmas in random order, each with a pre opinion, two argument
// screens drawn by the dilemma's treatment, and a post opinion; then the
// regressors and the thank-you screen.

async function moveSliders(page: Page) {
  const sliders = page.getByRole('slider');
  await expect(sliders).toHaveCount(2);
  for (const slider of await sliders.all()) {
    await slider.focus();
    await slider.press('ArrowRight');
  }
}

test('a participant walks grises-morales from terms to the thank-you screen', async ({
  page,
}) => {
  await page.goto('/experiments/grises-morales');

  await expect(page.getByText('Antes de empezar')).toBeVisible();
  await page.getByRole('button', { name: 'Ingresá' }).click();

  await expect(page.getByText(/te vamos a mostrar 6 dilemas/)).toBeVisible();
  await page.getByRole('button', { name: 'Empezar' }).click();

  for (let dilema = 1; dilema <= 5; dilema++) {
    await expect(page.getByText(`Dilema ${dilema} de 5`)).toBeVisible();
    await expect(page.getByText('¿Cuán de acuerdo estás?')).toBeVisible();
    await moveSliders(page);
    await page
      .getByRole('button', {
        name: dilema === 1 ? 'Continuar' : 'Leer argumentos',
      })
      .click();

    for (let argumento = 1; argumento <= 2; argumento++) {
      await expect(
        page.getByText(
          /¿Qué tan válido te parece este argumento\?|¿Qué tan válida te parece esta afirmación\?/,
        ),
      ).toBeVisible();
      await page.getByRole('radio', { name: 'Bastante' }).click();
      await page.getByRole('button', { name: 'Continuar' }).click();
    }

    await expect(page.getByText('¿Y ahora qué pensás?')).toBeVisible();
    await moveSliders(page);
    await page
      .getByRole('button', {
        name: dilema === 5 ? 'Continuar' : 'Siguiente dilema',
      })
      .click();
  }

  await expect(page.getByText('¡Esto último y terminamos!')).toBeVisible();
  const scales = page.getByRole('radiogroup');
  await expect(scales).toHaveCount(10);
  for (const scale of await scales.all()) {
    await scale.getByRole('radio').nth(2).click();
  }
  await page.getByLabel('Edad').fill('30');
  await page.getByLabel('Género:').click();
  await page.getByRole('option', { name: 'Prefiero no decirlo' }).click();
  await page.getByLabel('Nivel educativo:').click();
  await page.getByRole('option', { name: 'Universidad Completa' }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();

  await expect(page.getByText('¡Gracias por participar!')).toBeVisible();
});
