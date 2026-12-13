import { describe, expect, test, vi } from 'vitest'

vi.mock('../lib/supabaseClient', () => ({ supabase: {} }))

const { mergeFetched } = await import('./useGuests')

describe('mergeFetched', () => {
  test('keeps a row realtime delivered while the fetch was in flight', () => {
    const merged = mergeFetched([{ id: 1 }], [{ id: 2 }], new Set())
    expect(merged.map((row) => row.id).sort()).toEqual([1, 2])
  })

  test('the live copy of a row beats the stale fetched one', () => {
    const merged = mergeFetched(
      [{ id: 1, confirmation_status: 'sent' }],
      [{ id: 1, confirmation_status: 'bounced' }],
      new Set(),
    )
    expect(merged).toEqual([{ id: 1, confirmation_status: 'bounced' }])
  })

  test('a row deleted during the fetch does not come back', () => {
    const merged = mergeFetched([{ id: 1 }, { id: 2 }], [], new Set([2]))
    expect(merged).toEqual([{ id: 1 }])
  })
})
