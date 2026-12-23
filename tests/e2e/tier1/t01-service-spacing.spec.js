const { test, expect } = require('@playwright/test');
const { VIEWPORTS } = require('../helpers/viewports');
const { ROUTES } = require('../helpers/routes');

// Upper bounds in px for each vertical padding edge (T-01).
const DESKTOP_LIMITS = { intro: 16, section: 20 };
const MOBILE_LIMITS = { intro: 12, section: 16 };
const MAX_TITLE_TO_GRID_GAP = 24;
const SERVICE_ROUTES = [ROUTES.services, ROUTES.servicesPopulated];

async function readPaddings(locator) {
  return locator.evaluateAll((els) => els.map((el) => {
    const style = window.getComputedStyle(el);
    return { top: parseFloat(style.paddingTop), bottom: parseFloat(style.paddingBottom) };
  }));
}

function expectCompact(paddings, limit) {
  expect(paddings.length).toBeGreaterThan(0);
  for (const { top, bottom } of paddings) {
    expect(top).toBeGreaterThan(0);
    expect(top).toBeLessThanOrEqual(limit);
    expect(bottom).toBeGreaterThan(0);
    expect(bottom).toBeLessThanOrEqual(limit);
  }
}

async function expectCompactServicePages(page, viewport, limits) {
  await page.setViewportSize(viewport);
  for (const route of SERVICE_ROUTES) {
    await page.goto(route);
    await expect(page.locator('.lt-intro--collection')).toBeVisible();
    expectCompact(await readPaddings(page.locator('.lt-intro--collection')), limits.intro);
    expectCompact(await readPaddings(page.locator('.lt-collection .lt-section')), limits.section);
  }
}

test.describe('T-01: Service Page Spacing and Padding (Tier 1)', () => {
  test('T01-01: Intro and every section are compact on desktop (1440px)', async ({ page }) => {
    await expectCompactServicePages(page, VIEWPORTS.desktop, DESKTOP_LIMITS);
  });

  test('T01-02: Intro and every section are compact on tablet (1024px)', async ({ page }) => {
    await expectCompactServicePages(page, VIEWPORTS.tablet, DESKTOP_LIMITS);
  });

  test('T01-03: Intro and every section are compact on mobile (390px)', async ({ page }) => {
    await expectCompactServicePages(page, VIEWPORTS.mobile, MOBILE_LIMITS);
  });

  test('T01-04: Spacing between title/header and cards grid is narrow on desktop', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.desktop);
    await page.goto(ROUTES.servicesPopulated);

    const intro = page.locator('.lt-intro--collection');
    const firstSection = page.locator('.lt-collection .lt-section').first();
    const grid = firstSection.locator('.lt-pgrid');
    await expect(intro).toBeVisible();
    await expect(grid).toBeVisible();
    // The limit only applies when the first group has no sub-heading.
    await expect(firstSection.locator('.lt-head')).toHaveCount(0);

    const introBox = await intro.boundingBox();
    const gridBox = await grid.boundingBox();
    const gap = gridBox.y - (introBox.y + introBox.height);
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThanOrEqual(MAX_TITLE_TO_GRID_GAP);
  });

  test('T01-05: Service grid cards layout renders without vertical gaps overflow', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.desktop);
    await page.goto(ROUTES.servicesPopulated);

    const cards = page.locator('.lt-pgrid .lt-card');
    const cardCount = await cards.count();
    expect(cardCount).toBeGreaterThan(0);

    const firstCard = cards.first();
    await expect(firstCard).toBeVisible();

    const cardBox = await firstCard.boundingBox();
    expect(cardBox).not.toBeNull();
    expect(cardBox.height).toBeGreaterThan(100);
    expect(cardBox.width).toBeGreaterThan(150);
  });

  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    test(`T01-06: No horizontal overflow on ${name} (${viewport.width}px)`, async ({ page }) => {
      await page.setViewportSize(viewport);
      for (const route of SERVICE_ROUTES) {
        await page.goto(route);
        await expect(page.locator('.lt-intro--collection')).toBeVisible();
        const overflow = await page.evaluate(() => {
          const root = document.documentElement;
          return root.scrollWidth - root.clientWidth;
        });
        expect(overflow).toBeLessThanOrEqual(0);
      }
    });
  }
});
