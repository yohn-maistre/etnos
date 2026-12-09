import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accentRoles, contrast } from '../src/lib/appearance-color.ts'

test('palette presets and custom seeds retain readable accent text and button labels in both themes', () => {
  const seeds = [
    '#1f4e8c',
    '#3d6a3f',
    '#9a6b1f',
    '#5b4b8a',
    '#1e6a72',
    '#c5b0e2',
    '#aa8bd5',
    '#b7775c',
    '#7b9287',
    '#8b8b95',
    '#000000',
    '#ffffff',
    '#ffff00',
    '#ff0000',
    '#00ff00',
    '#0000ff',
    ...Array.from(
      { length: 400 },
      (_, i) => '#' + ((i * 41611) % 0x1000000).toString(16).padStart(6, '0'),
    ),
  ]
  for (const dark of [false, true])
    for (const seed of seeds) {
      const roles = accentRoles(seed, dark)
      assert.ok(contrast(roles.ink, dark ? '#2a292c' : '#eeeae5') >= 4.7, seed)
      assert.ok(contrast(roles.ink, roles.foreground) >= 4.5, seed)
    }
})

import { bases, baseRoles } from '../src/lib/appearance-bases.ts'
test('every base ramp has readable body and secondary text in both themes', () => {
  for (const base of bases)
    for (const dark of [false, true]) {
      const roles = baseRoles(base.id, dark)
      for (const surface of [
        '--reading-surface',
        '--page-ground',
        '--secondary',
      ] as const) {
        assert.ok(
          contrast(roles['--foreground'], roles[surface]) >= 4.5,
          base.id + ' primary',
        )
        assert.ok(
          contrast(roles['--muted-foreground'], roles[surface]) >= 4.5,
          base.id + ' muted ' + surface,
        )
      }
    }
})

import { scheduledTheme, solarDarkness, twilightProgress } from '../src/lib/appearance-schedule.ts'
import { themeFrame, THEME_SHIFT_MS } from '../src/lib/appearance-transition.ts'
test('automatic theme follows the sun over the site, blends through twilight, and manual choices override it', () => {
  // Jayapura (UTC+9). Sunset on 15 Nov 2026 is close to 08:45 UTC.
  for (const [iso, expected] of [
    ['2026-11-15T01:30:00Z', 'light'], // 10:30 local
    ['2026-11-15T07:30:00Z', 'light'], // 16:30 local
    ['2026-11-15T13:00:00Z', 'dark'], // 22:00 local
    ['2026-11-15T19:00:00Z', 'dark'], // 04:00 local
  ] as const) {
    const now = new Date(iso)
    assert.equal(scheduledTheme('clock', now), expected)
    assert.equal(scheduledTheme('light', now), 'light')
    assert.equal(scheduledTheme('dark', now), 'dark')
  }
  assert.equal(solarDarkness(new Date('2026-11-15T03:00:00Z')), 0)
  assert.equal(solarDarkness(new Date('2026-11-15T13:00:00Z')), 1)
  // Around sunset the blend is partial and only grows as the sun sinks.
  const steps = [8.6, 8.75, 8.9, 9.05].map((h) =>
    solarDarkness(new Date(Date.UTC(2026, 10, 15, 0, h * 60))),
  )
  assert.ok(steps.some((d) => d > 0.05 && d < 0.95))
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] >= steps[i - 1])

  // Wider ~2-hour twilight window for Grafit: full day = 0, near horizon ~ 0.5, full night = 1.
  assert.equal(twilightProgress(new Date('2026-11-15T03:00:00Z')), 0)
  assert.equal(twilightProgress(new Date('2026-11-15T13:00:00Z')), 1)
  const duskBand = [7.6, 8.0, 8.42, 8.9, 9.25].map((h) =>
    twilightProgress(new Date(Date.UTC(2026, 10, 15, 0, h * 60))),
  )
  assert.ok(duskBand[0] > 0 && duskBand[0] < 0.25, 'already warming nearly an hour before sunset')
  assert.ok(duskBand[2] > 0.42 && duskBand[2] < 0.58, 'near peak warm plum at sunset horizon')
  assert.ok(duskBand[4] > 0.85 && duskBand[4] < 1, 'still settling into dark Grafit nearly an hour after sunset')
  for (let i = 1; i < duskBand.length; i++) assert.ok(duskBand[i] >= duskBand[i - 1])
})
test('slow automatic shifts preserve AAA body and AA action contrast through both directions on every base', () => {
  assert.ok(THEME_SHIFT_MS >= 30000)
  for (const base of bases)
    for (const direction of [true, false])
      for (let step = 0; step <= 200; step++) {
        const frame = themeFrame(base.id, direction, step / 200, '#1f5ea8')
        for (const surface of [
          '--page-ground',
          '--reading-surface',
          '--background',
          '--card',
          '--popover',
          '--secondary',
          '--muted',
          '--sidebar',
        ]) {
          assert.ok(
            contrast(frame['--foreground'], frame[surface]) >= 7.0,
            `${base.id} ${direction} ${step}: --foreground on ${surface}`,
          )
          for (const ink of ['--muted-foreground', '--brand'])
            assert.ok(
              contrast(frame[ink], frame[surface]) >= 4.5,
              `${base.id} ${direction} ${step}: ${ink} on ${surface}`,
            )
        }
        assert.ok(
          contrast(frame['--brand'], frame['--brand-foreground']) >= 4.5,
        )
      }
})

test('Grafit default transitions through warm Catatan plum at dawn/dusk with zero faint text across all 21 steps', async () => {
  const { bases, baseRoles, accentSeed, DEFAULT_ACCENT, DEFAULT_BASE, CATATAN_PLUM, NIGHT_OCHRE } = await import(
    '../src/lib/appearance-bases.ts'
  )
  assert.equal(DEFAULT_BASE, 'graphite')
  assert.equal(DEFAULT_ACCENT, '#1f5ea8')
  assert.equal(bases[0].id, DEFAULT_BASE)
  assert.equal(bases[1].id, 'catatan')

  const day = themeFrame('graphite', false, 0, DEFAULT_ACCENT)
  const plum = themeFrame('graphite', false, 0.5, DEFAULT_ACCENT)
  const night = themeFrame('graphite', false, 1, DEFAULT_ACCENT)
  const dawnPlum = themeFrame('graphite', true, 0.5, DEFAULT_ACCENT)

  assert.equal(day['--page-ground'], '#fafafa')
  assert.equal(day['--reading-surface'], '#ffffff')
  assert.equal(plum['--page-ground'], '#2c1320')
  assert.equal(plum['--reading-surface'], '#351a29')
  assert.equal(plum['--brand'], NIGHT_OCHRE)
  assert.equal(dawnPlum['--page-ground'], '#2c1320')
  assert.equal(dawnPlum['--reading-surface'], '#351a29')
  assert.equal(night['--page-ground'], '#0a0a0a')
  assert.equal(night['--reading-surface'], '#171717')

  const surfaces = [
    '--page-ground',
    '--reading-surface',
    '--background',
    '--card',
    '--popover',
    '--secondary',
    '--muted',
    '--sidebar',
  ] as const
  for (const fromDark of [false, true]) {
    for (let i = 0; i <= 20; i++) {
      const t = i / 20
      const frame = themeFrame('graphite', fromDark, t, DEFAULT_ACCENT)
      for (const s of surfaces) {
        assert.ok(
          contrast(frame['--foreground'], frame[s]) >= 7.0,
          `graphite fromDark=${fromDark} t=${t.toFixed(2)}: --foreground on ${s}`,
        )
        assert.ok(
          contrast(frame['--muted-foreground'], frame[s]) >= 4.5,
          `graphite fromDark=${fromDark} t=${t.toFixed(2)}: --muted-foreground on ${s}`,
        )
        assert.ok(
          contrast(frame['--brand'], frame[s]) >= 4.5,
          `graphite fromDark=${fromDark} t=${t.toFixed(2)}: --brand on ${s}`,
        )
      }
      assert.ok(contrast(frame['--brand'], frame['--brand-foreground']) >= 4.5)
    }
  }

  // Catatan lapangan still keeps its plum/ochre pair when selected manually.
  assert.equal(accentSeed(CATATAN_PLUM, 'catatan', false), CATATAN_PLUM)
  assert.equal(accentSeed(CATATAN_PLUM, 'catatan', true), NIGHT_OCHRE)
  assert.equal(accentSeed(CATATAN_PLUM, 'graphite', true), CATATAN_PLUM, 'the pair belongs to Catatan lapangan only')
  assert.equal(accentSeed('#3d6a3f', 'catatan', true), '#3d6a3f', 'a chosen accent is never swapped')

  for (const baseId of ['graphite', 'catatan'] as const) {
    const seed = baseId === 'catatan' ? CATATAN_PLUM : DEFAULT_ACCENT
    for (const dark of [false, true]) {
      const r = baseRoles(baseId, dark)
      for (const surface of [r['--page-ground'], r['--background'], r['--secondary']]) {
        assert.ok(contrast(r['--foreground'], surface) >= 7, `${baseId} ink on ${surface}`)
        assert.ok(contrast(r['--muted-foreground'], surface) >= 4.5, `${baseId} muted on ${surface}`)
      }
      const a = accentRoles(accentSeed(seed, baseId, dark), dark, {
        background: r['--background'],
        raised: r['--secondary'],
      })
      assert.ok(contrast(a.ink, r['--background']) >= 4.5, `${baseId} accent on ${dark ? 'dark' : 'light'}`)
      assert.ok(contrast(a.ink, a.foreground) >= 4.5, `${baseId} label on the accent button`)
    }
  }
})
