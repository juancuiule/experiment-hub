import { expect, test } from '@playwright/test';

for (const scheme of ['light', 'dark'] as const) {
  test(`theme toggle shows the ${scheme}-mode icon without a hydration mismatch`, async ({
    browser,
  }) => {
    const page = await browser.newPage({ colorScheme: scheme });
    const hydrationErrors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error' && /hydrat/i.test(m.text())) hydrationErrors.push(m.text());
    });

    await page.goto('/experiments');
    const toggle = page.getByRole('button', { name: 'Toggle dark mode' });
    const [shown, hidden] =
      scheme === 'light' ? ['lucide-moon', 'lucide-sun'] : ['lucide-sun', 'lucide-moon'];

    await expect(toggle.locator(`svg.${shown}`)).toHaveCSS('opacity', '1');
    await expect(toggle.locator(`svg.${hidden}`)).toHaveCSS('opacity', '0');
    expect(hydrationErrors).toEqual([]);
    await page.close();
  });
}
