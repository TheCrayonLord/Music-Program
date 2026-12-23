import { statSync } from 'node:fs'
import { expect, test } from '@playwright/test'

// Start from an empty project, not the first-launch demo beat.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('beat-maker:seen', '1'))
})

test('the very first visit opens the demo beat, which plays', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: 'Edit Drums' }).click()
  await expect(page.locator('.cell.on').first()).toBeVisible()
  await expect(page.locator('.cell.on.soft').first()).toBeVisible()
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.locator('.cell.playhead').first()).toBeVisible({ timeout: 2000 })
  await context.close()
})

test('make a beat, reload, it is still there, export it', async ({ page }) => {
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(e.message))

  await page.goto('/')
  await page.getByRole('button', { name: 'Edit Drums' }).click()
  for (const step of [1, 5, 9, 13]) {
    await page.getByRole('button', { name: `Kick step ${step}`, exact: true }).click()
  }

  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.locator('.cell.playhead').first()).toBeVisible({ timeout: 2000 })
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.locator('.cell.playhead')).toHaveCount(0)

  await page.waitForTimeout(700) // autosave
  await page.reload()
  await page.getByRole('button', { name: 'Edit Drums' }).click()
  for (const step of [1, 5, 9, 13]) {
    await expect(
      page.getByRole('button', { name: `Kick step ${step}`, exact: true }),
    ).toHaveAttribute('aria-pressed', 'true')
  }
  await expect(page.locator('.cell.on')).toHaveCount(4)

  await page.getByRole('button', { name: /^Projects/ }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export WAV' }).click(),
  ])
  expect(download.suggestedFilename()).toBe('Untitled.wav')
  expect(statSync(await download.path()).size).toBeGreaterThan(100_000)
  expect(problems).toEqual([])
})

test('write a bass line in the piano roll and hear the song play through two patterns', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Edit Bass' }).click()
  const grid = page.getByRole('group', { name: 'Note grid' })
  const box = (await grid.boundingBox())!
  const view = (await page.locator('.roll-scroll').boundingBox())!
  // Tap a cell that is on screen.
  await page.mouse.click(box.x + 32 * 2 + 10, view.y + view.height / 2)
  await expect(page.locator('.note')).toHaveCount(1)

  await page.getByRole('button', { name: 'Add to song' }).click()
  await page.getByRole('menuitem', { name: 'New pattern' }).click()
  // Play starts from the selected block, so go back to the first one.
  await page.getByRole('button', { name: 'Pattern 1, position 1' }).click()
  await page.getByRole('radio', { name: 'Song' }).click()
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.locator('.block.playing')).toHaveText('Pattern 1')
  // 16 steps at 120 BPM is 2 s; the second block must light up after that.
  await expect(page.locator('.block.playing')).toHaveText('Pattern 2', { timeout: 6000 })
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.locator('.block.playing')).toHaveCount(0)
})

test('loads offline after first visit', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  // Give the worker a moment to finish caching the app shell.
  await page.waitForTimeout(1500)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit Drums' })).toBeVisible()
})
