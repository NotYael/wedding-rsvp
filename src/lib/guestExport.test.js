import { describe, expect, test } from 'vitest'
import { buildRows } from './guestExport'

describe('buildRows', () => {
  test('each guest says which events they are coming to', () => {
    const rows = buildRows([
      {
        members: [
          { name: 'Ana Cruz', is_primary: true, email: 'ana@example.com', attending_ceremony: true, attending_reception: false, dietary_restrictions: null, created_at: '2026-12-20T10:00:00Z' },
          { name: 'Ben Cruz', is_primary: false, email: 'ana@example.com', attending_ceremony: false, attending_reception: true, dietary_restrictions: 'vegan', created_at: '2026-12-20T10:00:00Z' },
        ],
      },
    ])
    expect(rows.map((row) => row.slice(0, 7))).toEqual([
      ['1', 'Ana Cruz', 'Primary', 'ana@example.com', 'Yes', 'No', ''],
      ['1', 'Ben Cruz', 'Attendee', 'ana@example.com', 'No', 'Yes', 'vegan'],
    ])
  })
})
