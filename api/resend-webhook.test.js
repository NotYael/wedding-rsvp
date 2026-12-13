import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Webhook } from 'svix'

let queries
let updated
const fakeAdmin = {
  from(table) {
    const query = { table, calls: [] }
    queries.push(query)
    const chain = new Proxy(
      {},
      {
        get(_, method) {
          if (method === 'then') {
            return (resolve) => resolve({ data: updated, error: null })
          }
          return (...args) => {
            query.calls.push([method, ...args])
            return chain
          }
        },
      },
    )
    return chain
  },
}

vi.mock('./_lib/supabaseAdmin.js', () => ({
  missingConfig: () => [],
  supabaseAdmin: () => fakeAdmin,
}))

const { POST, lowerStatusFilter } = await import('./resend-webhook.js')

const SECRET = `whsec_${Buffer.from('a-test-secret-of-some-length').toString('base64')}`

function signed(event, secret = SECRET) {
  const payload = JSON.stringify(event)
  const id = 'msg_test'
  const timestamp = new Date()
  const signature = new Webhook(secret).sign(id, timestamp, payload)
  return new Request('https://pookiesparty.com/api/resend-webhook', {
    method: 'POST',
    headers: {
      'svix-id': id,
      'svix-timestamp': String(Math.floor(timestamp.getTime() / 1000)),
      'svix-signature': signature,
    },
    body: payload,
  })
}

beforeEach(() => {
  queries = []
  updated = [{ id: 'row-1' }]
  process.env.RESEND_WEBHOOK_SECRET = SECRET
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

describe('lowerStatusFilter', () => {
  test('a delivery may only replace sent (or nothing yet)', () => {
    expect(lowerStatusFilter('delivered')).toBe(
      'confirmation_status.is.null,confirmation_status.in.(sent)',
    )
  })

  test('a bounce outranks everything before it', () => {
    expect(lowerStatusFilter('bounced')).toBe(
      'confirmation_status.is.null,confirmation_status.in.(sent,delivered,complained)',
    )
  })
})

describe('POST /api/resend-webhook', () => {
  test('applies the status in one conditional update keyed on the email id', async () => {
    const response = await POST(signed({ type: 'email.bounced', data: { email_id: 'em_1' } }))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, updated: 1 })
    expect(queries).toHaveLength(1)
    expect(queries[0].calls).toEqual([
      ['update', { confirmation_status: 'bounced' }],
      ['eq', 'confirmation_email_id', 'em_1'],
      ['or', lowerStatusFilter('bounced')],
      ['select', 'id'],
    ])
  })

  test('a late delivery that matches nothing lower is a quiet no-op', async () => {
    updated = []
    const response = await POST(signed({ type: 'email.delivered', data: { email_id: 'em_1' } }))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, updated: 0 })
  })

  test('untracked event types are acknowledged without touching the table', async () => {
    const response = await POST(signed({ type: 'email.opened', data: { email_id: 'em_1' } }))

    expect(response.status).toBe(200)
    expect(queries).toHaveLength(0)
  })

  test('a bad signature is rejected', async () => {
    const other = `whsec_${Buffer.from('some-other-secret-entirely').toString('base64')}`
    const response = await POST(signed({ type: 'email.bounced', data: { email_id: 'em_1' } }, other))

    expect(response.status).toBe(401)
    expect(queries).toHaveLength(0)
  })
})
