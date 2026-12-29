import { createHmac, randomUUID } from 'node:crypto'
import { sendConfirmations } from './_lib/sendConfirmations.js'
import { missingConfig, supabaseAdmin } from './_lib/supabaseAdmin.js'
import { MAX_PARTY_SIZE } from '../src/lib/rsvpLimits.js'

/**
 * Save one party's RSVP and email its confirmations.
 *
 * This is the only way rows get into `guests`: the table has no public INSERT
 * policy, so everything a guest submits passes the checks below first. Before
 * this endpoint existed the browser inserted rows itself, and anyone could add
 * rows with any address and have the site email it.
 *
 * What still bounds abuse is the rate limiting: a capped number of parties an
 * hour per connection, and a few confirmations a day per address.
 */

/* Not lower: Philippine mobile carriers put many phones behind one shared IP
   (CGNAT), so unrelated guests replying right after the invites go out can
   count as one connection. */
export const PARTIES_PER_IP_PER_HOUR = 20
export const CONFIRMATIONS_PER_ADDRESS_PER_DAY = 3

const LIMITS = { name: 120, email: 254, dietary: 500 }
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

const text = (value) => (typeof value === 'string' ? value.trim() : '')

/** Validate the request body. Returns `{ guests }` or `{ error }`. */
export function parseParty(body) {
  const list = body?.guests
  if (!Array.isArray(list) || list.length === 0) return { error: 'Add at least one guest.' }
  if (list.length > MAX_PARTY_SIZE) {
    return { error: `One RSVP can cover at most ${MAX_PARTY_SIZE} guests.` }
  }

  const guests = []
  for (const raw of list) {
    const name = text(raw?.name)
    const email = text(raw?.email).toLowerCase()
    const dietary = text(raw?.dietary)
    const ceremony = raw?.ceremony === true
    const reception = raw?.reception === true

    if (!name) return { error: 'Each guest needs a name.' }
    if (name.length > LIMITS.name) return { error: `"${name.slice(0, 40)}…" is too long for a name.` }
    if (email.length > LIMITS.email || !EMAIL_PATTERN.test(email)) {
      return { error: `"${name}" needs a valid email address.` }
    }
    if (dietary.length > LIMITS.dietary) return { error: 'Dietary notes are too long.' }
    if (!ceremony && !reception) return { error: `Choose at least one event for "${name}".` }

    guests.push({ name, email, dietary: dietary || null, ceremony, reception })
  }
  return { guests }
}

/* Vercel sets x-real-ip and x-forwarded-for itself, so the client cannot spoof
   them. The address is stored only as a keyed hash: enough to count
   submissions, useless to anyone reading the table. */
function connectionKey(request) {
  const ip =
    request.headers.get('x-real-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0].trim() ??
    'unknown'
  return createHmac('sha256', process.env.SUPABASE_SECRET_KEY).update(ip).digest('hex')
}

const hoursAgo = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString()

async function partiesFromConnection(admin, key) {
  const { data, error } = await admin
    .from('guests')
    .select('party_id')
    .eq('submitted_from', key)
    .gte('created_at', hoursAgo(1))
  if (error) throw error
  return new Set(data.map((row) => row.party_id)).size
}

/** Addresses that already received the daily maximum of confirmations. */
async function saturatedAddresses(admin, emails) {
  const { data, error } = await admin
    .from('guests')
    .select('email, confirmation_email_id')
    .in('email', emails)
    .gte('confirmation_sent_at', hoursAgo(24))
    .not('confirmation_email_id', 'is', null)
  if (error) throw error

  // Several rows share one email id when people share an address.
  const sends = new Map()
  for (const row of data) {
    if (!sends.has(row.email)) sends.set(row.email, new Set())
    sends.get(row.email).add(row.confirmation_email_id)
  }
  return new Set(
    [...sends].filter(([, ids]) => ids.size >= CONFIRMATIONS_PER_ADDRESS_PER_DAY).map(([email]) => email),
  )
}

export async function POST(request) {
  const missing = missingConfig()
  if (missing.length) {
    console.error('rsvp: missing env vars', missing)
    return json({ error: 'RSVPs are not configured.' }, 500)
  }

  let body
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Malformed JSON body.' }, 400)
  }

  const { guests, error: invalid } = parseParty(body)
  if (invalid) return json({ error: invalid }, 400)

  const admin = supabaseAdmin()
  const key = connectionKey(request)

  let skipEmails
  try {
    if ((await partiesFromConnection(admin, key)) >= PARTIES_PER_IP_PER_HOUR) {
      return json({ error: 'Too many RSVPs from this connection. Please try again in an hour.' }, 429)
    }
    skipEmails = await saturatedAddresses(admin, [...new Set(guests.map((g) => g.email))])
  } catch (error) {
    console.error('rsvp: rate limit lookup failed', error)
    return json({ error: 'Could not save the RSVP.' }, 500)
  }

  // Generated here, not by the browser, so nobody can add rows to another party.
  const partyId = randomUUID()
  const { data: rows, error: insertError } = await admin
    .from('guests')
    .insert(
      guests.map((guest, index) => ({
        party_id: partyId,
        is_primary: index === 0,
        name: guest.name,
        email: guest.email,
        dietary_restrictions: guest.dietary,
        attending_ceremony: guest.ceremony,
        attending_reception: guest.reception,
        submitted_from: key,
      })),
    )
    .select('id, name, email, is_primary, attending_ceremony, attending_reception')

  if (insertError) {
    console.error('rsvp: insert failed', insertError)
    return json({ error: 'Could not save the RSVP.' }, 500)
  }

  // The RSVP is saved; a missing or failed email shows in the admin log
  // rather than failing the guest's submission.
  if (!process.env.RESEND_API_KEY) {
    console.error('rsvp: RESEND_API_KEY missing, confirmations not sent', partyId)
    return json({ ok: true })
  }
  if (skipEmails.size) console.warn('rsvp: daily cap reached, not emailing', [...skipEmails])

  const outcome = await sendConfirmations(admin, rows, {
    apiKey: process.env.RESEND_API_KEY,
    skipEmails,
  })
  return json({ ok: true, ...outcome })
}
