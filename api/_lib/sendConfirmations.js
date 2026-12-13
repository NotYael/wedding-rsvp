import { groupByEmail } from './groupByEmail.js'
import { renderConfirmation } from './renderConfirmation.js'
import {
  CONTACT_PHONE,
  COUPLE,
  DRESS_CODE,
  VENUES,
  WEDDING_DATE,
} from '../../src/lib/eventDetails.js'

const FROM = `${COUPLE} <rsvp@pookiesparty.com>`
const RESEND_ENDPOINT = 'https://api.resend.com/emails'
const SEND_TIMEOUT_MS = 10_000

const details = {
  couple: COUPLE,
  weddingDate: WEDDING_DATE,
  contactPhone: CONTACT_PHONE,
  venues: VENUES,
  dressCode: DRESS_CODE,
}

async function postToResend(body, apiKey) {
  return fetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    // A hung call would otherwise hold the function until Vercel kills it,
    // and the rows would never get a status.
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  })
}

async function sendOne(group, apiKey) {
  const { subject, html, text } = renderConfirmation(group, details)
  const body = { from: FROM, to: [group.email], subject, html, text }

  let response = await postToResend(body, apiKey)
  // One retry for a rate limit or a Resend outage blip; two parties submitting
  // in the same second can trip the 10 requests/second team limit.
  if (response.status === 429 || response.status >= 500) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    response = await postToResend(body, apiKey)
  }

  if (!response.ok) {
    throw new Error(`Resend responded ${response.status}: ${await response.text()}`)
  }

  const { id } = await response.json()
  return id
}

/**
 * Email one confirmation per distinct address in a freshly saved party, and
 * record each outcome on that address's rows.
 *
 * Each group's result is written as soon as its own send returns, not after
 * the whole party: Resend's webhook can report a bounce within a second, and
 * it is matched on the email id, so the id has to be on the row by then.
 *
 * `skipEmails` holds addresses that must not be emailed (the per-address cap);
 * their rows are left unsent, which the admin views show as "Never sent".
 */
export async function sendConfirmations(admin, rows, { apiKey, skipEmails = new Set() }) {
  const groups = groupByEmail(rows).filter((group) => !skipEmails.has(group.email))

  const results = await Promise.all(
    groups.map(async (group) => {
      const ids = group.people.map((person) => person.id)
      let update
      try {
        const emailId = await sendOne(group, apiKey)
        update = {
          confirmation_sent_at: new Date().toISOString(),
          confirmation_email_id: emailId,
          confirmation_status: 'sent',
        }
      } catch (error) {
        console.error('sendConfirmations: send failed', group.email, error?.message)
        update = { confirmation_sent_at: new Date().toISOString(), confirmation_status: 'failed' }
      }

      // supabase-js reports failure in `error` rather than throwing.
      const { error: saveError } = await admin.from('guests').update(update).in('id', ids)
      if (saveError) console.error('sendConfirmations: could not record outcome', ids, saveError)

      return update.confirmation_status
    }),
  )

  return {
    sent: results.filter((status) => status === 'sent').length,
    failed: results.filter((status) => status === 'failed').length,
  }
}
