import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

/* A stand-in for the Supabase admin client. Every query records its chained
   calls; `respond` decides what each query resolves to. */
let queries
let respond
const fakeAdmin = {
  from(table) {
    const query = { table, calls: [] }
    queries.push(query)
    const chain = new Proxy(
      {},
      {
        get(_, method) {
          if (method === 'then') {
            return (resolve, reject) => Promise.resolve(respond(query)).then(resolve, reject)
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

const { POST, parseParty, PARTIES_PER_IP_PER_HOUR } = await import('./rsvp.js')

const has = (query, method) => query.calls.find(([name]) => name === method)
const inserts = () => queries.filter((q) => has(q, 'insert'))
const updates = () => queries.filter((q) => has(q, 'update'))

/* Defaults: no earlier submissions, insert succeeds and echoes ids. */
function defaultRespond({ recentParties = [], sentToAddress = [], insertError = null } = {}) {
  return (query) => {
    const insert = has(query, 'insert')
    if (insert) {
      if (insertError) return { data: null, error: insertError }
      return { data: insert[1].map((row, i) => ({ id: `row-${i}`, ...row })), error: null }
    }
    if (has(query, 'update')) return { data: null, error: null }
    if (query.calls.some(([m, col]) => m === 'eq' && col === 'submitted_from')) {
      return { data: recentParties.map((party_id) => ({ party_id })), error: null }
    }
    if (has(query, 'in')) return { data: sentToAddress, error: null }
    throw new Error(`unexpected query ${JSON.stringify(query.calls)}`)
  }
}

const guest = (overrides = {}) => ({
  name: 'Ana Cruz',
  email: 'ana@example.com',
  dietary: '',
  ceremony: true,
  reception: true,
  ...overrides,
})

const request = (body, ip = '203.0.113.7') =>
  new Request('https://pookiesparty.com/api/rsvp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

let resend
beforeEach(() => {
  queries = []
  respond = defaultRespond()
  process.env.SUPABASE_SECRET_KEY = 'test-secret'
  process.env.RESEND_API_KEY = 're_test'
  let n = 0
  resend = vi.fn(async () => new Response(JSON.stringify({ id: `email-${++n}` }), { status: 200 }))
  vi.stubGlobal('fetch', resend)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('parseParty', () => {
  test('accepts a party and normalises it', () => {
    const { guests } = parseParty({
      guests: [guest({ name: '  Ana Cruz ', email: ' Ana@Example.COM ', dietary: '  ' })],
    })
    expect(guests).toEqual([
      { name: 'Ana Cruz', email: 'ana@example.com', dietary: null, ceremony: true, reception: true },
    ])
  })

  test.each([
    ['no body', undefined],
    ['no guests', { guests: [] }],
    ['guests not a list', { guests: 'ana' }],
    ['more than ten guests', { guests: Array.from({ length: 11 }, () => guest()) }],
    ['missing name', { guests: [guest({ name: '  ' })] }],
    ['overlong name', { guests: [guest({ name: 'x'.repeat(121) })] }],
    ['bad email', { guests: [guest({ email: 'ana@nowhere' })] }],
    ['email not a string', { guests: [guest({ email: ['a@b.co'] })] }],
    ['overlong dietary note', { guests: [guest({ dietary: 'x'.repeat(501) })] }],
    ['no event chosen', { guests: [guest({ ceremony: false, reception: false })] }],
    ['events as truthy strings', { guests: [guest({ ceremony: 'yes', reception: 'yes' })] }],
  ])('rejects %s', (_, body) => {
    expect(parseParty(body).error).toBeTruthy()
  })

  test('an overlong name says so rather than asking for a name', () => {
    expect(parseParty({ guests: [guest({ name: 'x'.repeat(121) })] }).error).toMatch(/too long/)
  })
})

describe('POST /api/rsvp', () => {
  test('saves the party under a server-made id and emails each address once', async () => {
    const response = await POST(
      request({
        guests: [
          guest(),
          guest({ name: 'Ben Cruz', email: 'ANA@example.com', ceremony: false }),
          guest({ name: 'Cara Cruz', email: 'cara@example.com', dietary: 'No nuts' }),
        ],
      }),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, sent: 2, failed: 0 })

    const rows = has(inserts()[0], 'insert')[1]
    expect(rows).toHaveLength(3)
    expect(new Set(rows.map((r) => r.party_id)).size).toBe(1)
    expect(rows[0].party_id).toMatch(/^[0-9a-f-]{36}$/)
    expect(rows.map((r) => r.is_primary)).toEqual([true, false, false])
    expect(rows[1]).toMatchObject({ attending_ceremony: false, attending_reception: true })
    expect(rows[2].dietary_restrictions).toBe('No nuts')

    // The connection is stored hashed, never as the raw address.
    expect(rows[0].submitted_from).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(rows)).not.toContain('203.0.113.7')

    // Ana and Ben share an address: one email for both, plus one for Cara.
    expect(resend).toHaveBeenCalledTimes(2)
    const recipients = resend.mock.calls.map(([, init]) => JSON.parse(init.body).to[0]).sort()
    expect(recipients).toEqual(['ana@example.com', 'cara@example.com'])

    // Each address's rows get its own email id and status.
    const recorded = updates().map((q) => ({ update: has(q, 'update')[1], ids: has(q, 'in')[2] }))
    expect(recorded).toHaveLength(2)
    for (const { update } of recorded) {
      expect(update).toMatchObject({ confirmation_status: 'sent' })
      expect(update.confirmation_email_id).toMatch(/^email-/)
    }
    expect(recorded.map((r) => r.ids.length).sort()).toEqual([1, 2])
  })

  test('the same connection is hashed the same way, so the limit can count it', async () => {
    await POST(request({ guests: [guest()] }))
    await POST(request({ guests: [guest()] }))
    const keys = inserts().map((q) => has(q, 'insert')[1][0].submitted_from)
    expect(keys[0]).toBe(keys[1])

    await POST(request({ guests: [guest()] }, '198.51.100.1'))
    expect(has(inserts()[2], 'insert')[1][0].submitted_from).not.toBe(keys[0])
  })

  test(`refuses a connection that already sent ${PARTIES_PER_IP_PER_HOUR} parties this hour`, async () => {
    respond = defaultRespond({
      recentParties: ['p1', ...Array.from({ length: PARTIES_PER_IP_PER_HOUR }, (_, i) => `p${i + 1}`)],
    })

    const response = await POST(request({ guests: [guest()] }))

    expect(response.status).toBe(429)
    expect((await response.json()).error).toMatch(/try again in an hour/)
    expect(inserts()).toHaveLength(0)
    expect(resend).not.toHaveBeenCalled()
  })

  test('counts parties, not rows, toward the connection limit', async () => {
    // Four parties of several people each is still under the limit.
    respond = defaultRespond({ recentParties: ['p1', 'p1', 'p1', 'p2', 'p3', 'p4', 'p4'] })

    const response = await POST(request({ guests: [guest()] }))

    expect(response.status).toBe(200)
  })

  test('saves the RSVP but does not email an address that hit its daily cap', async () => {
    respond = defaultRespond({
      sentToAddress: [
        { email: 'ana@example.com', confirmation_email_id: 'a' },
        { email: 'ana@example.com', confirmation_email_id: 'a' },
        { email: 'ana@example.com', confirmation_email_id: 'b' },
        { email: 'ana@example.com', confirmation_email_id: 'c' },
        { email: 'cara@example.com', confirmation_email_id: 'd' },
      ],
    })

    const response = await POST(
      request({ guests: [guest(), guest({ name: 'Cara Cruz', email: 'cara@example.com' })] }),
    )

    expect(response.status).toBe(200)
    expect(inserts()).toHaveLength(1)
    const recipients = resend.mock.calls.map(([, init]) => JSON.parse(init.body).to[0])
    expect(recipients).toEqual(['cara@example.com'])
  })

  test('a failed email still saves the RSVP and marks the rows failed', async () => {
    resend.mockImplementation(async () => new Response('nope', { status: 422 }))

    const response = await POST(request({ guests: [guest()] }))

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ ok: true, sent: 0, failed: 1 })
    expect(has(updates()[0], 'update')[1]).toMatchObject({ confirmation_status: 'failed' })
  })

  test('retries Resend once after a rate limit', async () => {
    resend
      .mockImplementationOnce(async () => new Response('slow down', { status: 429 }))
      .mockImplementationOnce(async () => new Response(JSON.stringify({ id: 'email-r' })))

    const response = await POST(request({ guests: [guest()] }))

    expect(await response.json()).toMatchObject({ sent: 1, failed: 0 })
    expect(resend).toHaveBeenCalledTimes(2)
  })

  test('the email carries the final subject, not a test marker', async () => {
    await POST(request({ guests: [guest()] }))

    const { subject, from } = JSON.parse(resend.mock.calls[0][1].body)
    expect(subject).not.toMatch(/test/i)
    expect(from).toBe('Marco & Alessandra <rsvp@pookiesparty.com>')
  })

  test('without a Resend key the RSVP is still saved', async () => {
    delete process.env.RESEND_API_KEY

    const response = await POST(request({ guests: [guest()] }))

    expect(response.status).toBe(200)
    expect(inserts()).toHaveLength(1)
    expect(resend).not.toHaveBeenCalled()
  })

  test('an invalid party is rejected before anything is read or written', async () => {
    const response = await POST(request({ guests: [guest({ email: 'nope' })] }))

    expect(response.status).toBe(400)
    expect((await response.json()).error).toMatch(/valid email/)
    expect(queries).toHaveLength(0)
  })

  test('malformed JSON is a 400', async () => {
    const response = await POST(request('{not json'))
    expect(response.status).toBe(400)
  })

  test('a failed insert is a 500 and sends nothing', async () => {
    respond = defaultRespond({ insertError: { message: 'boom' } })

    const response = await POST(request({ guests: [guest()] }))

    expect(response.status).toBe(500)
    expect(resend).not.toHaveBeenCalled()
  })

  test('a failed rate-limit lookup is a 500, not an unchecked insert', async () => {
    respond = (query) =>
      has(query, 'insert') ? { data: [], error: null } : { data: null, error: { message: 'down' } }

    const response = await POST(request({ guests: [guest()] }))

    expect(response.status).toBe(500)
    expect(inserts()).toHaveLength(0)
  })
})
