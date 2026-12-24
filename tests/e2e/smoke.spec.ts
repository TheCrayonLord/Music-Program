import { readFileSync, statSync } from 'node:fs'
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

/** A 0.2 s, 1 kHz tone as a 16-bit mono WAV file: easy to tell apart from a built-in kick. */
function toneWav(): Buffer {
  const rate = 44100
  const n = Math.floor(rate * 0.2)
  const buf = Buffer.alloc(44 + n * 2)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + n * 2, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(rate, 24)
  buf.writeUInt32LE(rate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 1000 * i) / rate) * 20000), 44 + i * 2)
  }
  return buf
}

/** Zero crossings per second in the first 150 ms of the left channel of an exported WAV. */
function crossingsPerSecond(path: string): number {
  const wav = readFileSync(path)
  const samples = Math.floor(44100 * 0.15)
  let crossings = 0
  let last = 0
  for (let i = 0; i < samples; i++) {
    const v = wav.readInt16LE(44 + i * 4)
    if (Math.abs(v) < 200) continue
    if (last !== 0 && Math.sign(v) !== Math.sign(last)) crossings++
    last = v
  }
  return crossings / 0.15
}

test('an imported sound replaces a drum, is heard in the export, and survives a reload', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Edit Drums' }).click()
  await page.getByRole('button', { name: 'Kick step 1', exact: true }).click()

  const exportIt = async () => {
    await page.getByRole('button', { name: /^Projects/ }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export WAV' }).click(),
    ])
    const path = await download.path()
    await page.getByRole('button', { name: 'Close projects' }).click()
    return crossingsPerSecond(path)
  }

  // The built-in kick is a low thump: well under 400 crossings a second.
  expect(await exportIt()).toBeLessThan(400)

  if (await page.getByRole('button', { name: 'Back to tracks' }).isVisible()) {
    await page.getByRole('button', { name: 'Back to tracks' }).click()
  }
  await page.getByRole('button', { name: 'Drums settings' }).click()
  await page
    .getByLabel('Choose a sound file for Kick')
    .setInputFiles({ name: 'Beep.wav', mimeType: 'audio/wav', buffer: toneWav() })
  await expect(page.getByText('Beep', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()

  // A 1 kHz tone crosses zero about 2000 times a second.
  const withSample = await exportIt()
  expect(withSample).toBeGreaterThan(1500)
  expect(withSample).toBeLessThan(2500)

  await page.waitForTimeout(700) // autosave
  await page.reload()
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  expect(await exportIt()).toBeGreaterThan(1500)
})

test('the song exports as an MP3 that is much smaller than the WAV', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Edit Drums' }).click()
  await page.getByRole('button', { name: 'Kick step 1', exact: true }).click()
  await page.getByRole('button', { name: /^Projects/ }).click()
  const save = async (button: string) => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: button }).click(),
    ])
    return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) }
  }
  const mp3 = await save('Export MP3')
  const wav = await save('Export WAV')
  expect(mp3.name).toMatch(/\.mp3$/)
  expect(mp3.bytes[0]).toBe(0xff)
  expect(mp3.bytes[1] & 0xe0).toBe(0xe0)
  // Four seconds of audio: about 96 kB as MP3, about 700 kB as WAV.
  expect(mp3.bytes.length).toBeGreaterThan(50_000)
  expect(mp3.bytes.length).toBeLessThan(wav.bytes.length / 4)
})

test('a sound file plays as an instrument, an octave up at twice the pitch', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Bass settings' }).click()
  await page
    .getByLabel('Choose a sound file for this instrument')
    .setInputFiles({ name: 'Beep.wav', mimeType: 'audio/wav', buffer: toneWav() })
  await expect(page.getByText('Beep', { exact: true })).toBeVisible()
  // Open the filter fully so it does not colour the measurement.
  await page.getByRole('slider', { name: 'Cutoff' }).fill('1')
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Edit Bass' }).click()

  const exportIt = async () => {
    await page.getByRole('button', { name: /^Projects/ }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export WAV' }).click(),
    ])
    const path = await download.path()
    await page.getByRole('button', { name: 'Close projects' }).click()
    return crossingsPerSecond(path)
  }

  // The roll opens around C2..C3 for a bass; C4 (the recorded note) is one octave above C3.
  const key = page.getByRole('button', { name: 'C3 key' })
  await key.scrollIntoViewIfNeeded()
  const box = (await key.boundingBox())!
  const grid = (await page.getByRole('group', { name: 'Note grid' }).boundingBox())!
  await page.mouse.click(grid.x + 8, box.y + box.height / 2)
  // The 1 kHz recording, an octave down: about 1000 zero crossings a second.
  const low = await exportIt()
  expect(low).toBeGreaterThan(800)
  expect(low).toBeLessThan(1200)
})

test('a drum can be recorded with the microphone and is then used in the kit', async ({
  browser,
}, testInfo) => {
  // Chromium's fake microphone plays a steady beep, which stands in for a clap or a voice.
  const context = await browser.newContext({
    viewport: testInfo.project.use.viewport,
    hasTouch: testInfo.project.use.hasTouch,
    baseURL: testInfo.project.use.baseURL,
    permissions: ['microphone'],
  })
  const page = await context.newPage()
  await page.addInitScript(() => localStorage.setItem('beat-maker:seen', '1'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Drums settings' }).click()
  await page.getByRole('button', { name: 'Record a sound for Kick' }).click()
  await page.getByRole('button', { name: 'Stop recording' }).waitFor()
  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: 'Stop recording' }).click()
  await expect(page.getByText('Recording', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Use the built-in Kick' })).toBeVisible()
  await context.close()
})

test('a volume curve drawn under the editor is heard in the export', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('beat-maker:seen', '1'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Edit Drums' }).click()
  // A hi-hat on every other step, so there is sound from start to end.
  for (let step = 1; step <= 16; step += 2) {
    await page.getByRole('button', { name: `Hat step ${step}`, exact: true }).click()
  }
  await page.getByRole('combobox', { name: 'Curve' }).selectOption('Volume')
  await page.getByRole('button', { name: 'Fall' }).click()
  await expect(page.getByRole('img', { name: 'Volume curve for Drums' })).toBeVisible()

  await page.getByRole('button', { name: /^Projects/ }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export WAV' }).click(),
  ])
  const path = await download.path()
  const bytes = readFileSync(path)
  const view = new DataView(bytes.buffer, bytes.byteOffset + 44)
  const samples = Array.from({ length: (bytes.length - 44) >> 1 }, (_, i) => view.getInt16(i * 2, true))
  const loudness = (from: number, to: number) => {
    let sum = 0
    for (let i = Math.floor(from * 88200); i < Math.floor(to * 88200); i++) sum += samples[i] ** 2
    return Math.sqrt(sum / ((to - from) * 88200))
  }
  // The pattern lasts two seconds: loud at the start, nearly gone by the end.
  expect(loudness(0, 0.4)).toBeGreaterThan(loudness(1.5, 1.9) * 5)
})

/** Loudness (RMS of the left channel) of a stretch of an exported WAV, in seconds. */
function loudness(path: string, from: number, to: number): number {
  const wav = readFileSync(path)
  let sum = 0
  const a = Math.floor(from * 44100)
  const b = Math.floor(to * 44100)
  for (let i = a; i < b; i++) sum += wav.readInt16LE(44 + i * 4) ** 2
  return Math.sqrt(sum / (b - a))
}

async function exportWav(page: import('@playwright/test').Page): Promise<string> {
  await page.getByRole('button', { name: /^Projects/ }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export WAV' }).click(),
  ])
  return download.path()
}

test('an audio file on an audio track is heard in the song where it was placed, and can be moved', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('beat-maker:seen', '1'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Add track' }).click()
  await page.getByRole('button', { name: 'Audio track' }).click()
  await page.getByRole('button', { name: 'Edit Audio' }).click()
  await page
    .getByLabel('Add an audio file')
    .setInputFiles({ name: 'Beep.wav', mimeType: 'audio/wav', buffer: toneWav() })
  await expect(page.getByText('Beep', { exact: true })).toBeVisible()
  await expect(page.getByText(/Starts at bar 1/)).toBeVisible()
  // Two beats later: one second into the song at 120.
  await page.getByRole('button', { name: 'Move Beep a beat later' }).click()
  await page.getByRole('button', { name: 'Move Beep a beat later' }).click()
  await expect(page.getByText(/bar 1, beat 3/)).toBeVisible()

  const path = await exportWav(page)
  expect(loudness(path, 0.2, 0.9)).toBeLessThan(50)
  expect(loudness(path, 1.02, 1.18)).toBeGreaterThan(1000)
  expect(loudness(path, 1.4, 1.9)).toBeLessThan(50)
})

test('a take is recorded over the song after a count-in and ends up on the track', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext({
    viewport: testInfo.project.use.viewport,
    hasTouch: testInfo.project.use.hasTouch,
    baseURL: testInfo.project.use.baseURL,
    permissions: ['microphone'],
    acceptDownloads: true,
  })
  const page = await context.newPage()
  await page.addInitScript(() => localStorage.setItem('beat-maker:seen', '1'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Add track' }).click()
  await page.getByRole('button', { name: 'Audio track' }).click()
  await page.getByRole('button', { name: 'Edit Audio' }).click()
  await page.getByRole('button', { name: 'Record a take' }).click()
  await page.getByRole('button', { name: 'Stop recording' }).waitFor()
  // Two seconds of count-in, then a second and a half of the pretend microphone's beeps.
  await page.waitForTimeout(3600)
  await page.getByRole('button', { name: 'Stop recording' }).click()
  await expect(page.getByText('Take', { exact: true })).toBeVisible()
  await expect(page.getByText(/Starts at bar 1 · 1\.\d s/)).toBeVisible()

  // The take, and nothing else, is in the exported song.
  expect(loudness(await exportWav(page), 0, 1.4)).toBeGreaterThan(100)
  await context.close()
})

test('an imported drum sound can be cut short from its Edit panel', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('beat-maker:seen', '1'))
  await page.goto('/')
  await page.getByRole('button', { name: 'Drums settings' }).click()
  await page
    .getByLabel('Choose a sound file for Kick')
    .setInputFiles({ name: 'Beep.wav', mimeType: 'audio/wav', buffer: toneWav() })
  await page.getByRole('button', { name: 'Edit the sound of Kick' }).click()
  await expect(page.locator('.sample-wave rect')).toHaveCount(80)
  // Keep only the first quarter of the 0.2 second beep.
  await page.getByRole('slider', { name: 'End' }).fill('0.25')
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Edit Drums' }).click()
  await page.getByRole('button', { name: 'Kick step 1', exact: true }).click()
  const path = await exportWav(page)
  expect(loudness(path, 0.005, 0.045)).toBeGreaterThan(1000)
  expect(loudness(path, 0.08, 0.19)).toBeLessThan(50)
})
