/**
 * Build the confirmation email for one recipient address.
 *
 * The layout follows the site card for card -- olive hero with the couple
 * drawing, cream details with the church and reception drawings, the orange
 * dress code card, the brown thank-you -- so the email reads as the same
 * object as the page the guest just filled in.
 *
 * Everything that matters is inline-styled and laid out in tables: email
 * clients strip <style> blocks unpredictably and Outlook's Word engine ignores
 * div padding. The one <style> block carries @font-face only, as progressive
 * enhancement -- clients that honour it (Apple Mail) get the real faces,
 * clients that drop it (Gmail, Outlook) fall through to the stacks below.
 * That is why the couple's names in the hero are an image: it is the one place
 * a Georgia fallback would look wrong.
 *
 * Artwork is PNG under /email/ on the site, since Gmail and Outlook do not
 * show SVG. The church and reception drawings are flattened onto the cream,
 * because email has no equivalent of the site's multiply blend.
 *
 * A plain text alternative always goes out alongside the HTML, which helps
 * deliverability and is what some clients render.
 */

const OLIVE = '#15221f'
const CREAM = '#e9d6be'
const RUST = '#a24015'
const ORANGE = '#782c0a'
const BROWN = '#3b2515'
const INK = '#2a1114'
const PAGE = '#fbf7f5'
const MUTED = '#7d7069'

/* Ends in `serif`, not `cursive`, on purpose: bare `cursive` resolves to Comic
   Sans MS on Windows -- the same trap documented in fonts.css. Georgia is a far
   better stand-in for a script face than Comic Sans is. */
const SCRIPT = "'Imperial Script','Snell Roundhand','Apple Chancery',Georgia,serif"
const UI = "Montserrat,'Helvetica Neue',Helvetica,Arial,sans-serif"

/* Email has no origin of its own, so every asset needs an absolute URL. The
   www host is canonical; the bare domain answers with a redirect, which not
   every mail client's image loader follows. */
const SITE_ORIGIN = 'https://www.pookiesparty.com'
const FONT_ORIGIN = `${SITE_ORIGIN}/fonts`
const ART = `${SITE_ORIGIN}/email`

const escape = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const attends = (person, key) => Boolean(person[`attending_${key}`])

const eventsFor = (person, venues) => venues.filter((v) => attends(person, v.key))

const oneLine = (lines) => lines.join(' ')

const mapsUrl = (v) =>
  `https://maps.google.com/?q=${encodeURIComponent(`${oneLine(v.venue)}, ${oneLine(v.address)}`)}`

/** "Ana", "Ana and Ben", "Ana, Ben and Cara". */
const listNames = (names) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

const p = (style, html) => `<p style="margin:0;${style}">${html}</p>`

/** The uppercase, wide-tracked label used for "When" / "Where" on the site. */
const label = (text, color) =>
  p(`margin-bottom:6px;font-family:${UI};font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:${color};`, escape(text))

const img = (file, width, alt = '', style = '') =>
  `<img src="${ART}/${file}" width="${width}" alt="${escape(alt)}" style="display:block;width:${width}px;max-width:100%;height:auto;border:0;${style}">`

/* Sets the inbox preview line. Without it clients preview the first text in
   the body. The trailing joiners stop them padding it with body text. */
const preheader = (text) =>
  `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${escape(text)}${'&#8199;&#847;'.repeat(40)}</div>`

export function renderConfirmation(group, details) {
  const { couple, weddingDate, contactPhone, venues, dressCode = [] } = details
  const { people } = group

  // Only show details for events somebody at this address is actually coming to.
  const relevantVenues = venues.filter((v) => people.some((p) => attends(p, v.key)))

  const roster = people.map((person) => ({
    name: person.name,
    events: eventsFor(person, venues).map((v) => v.title),
  }))

  const attendance = ({ events }) => (events.length ? events.join(' + ') : 'Not attending')
  const firstNames = listNames(people.map((person) => person.name.trim().split(/\s+/)[0]))
  const shortDate = weddingDate.replace(/,\s*\d{4}$/, '')

  const subject = `You're on the list for ${shortDate} — ${couple}`

  const text = [
    couple,
    'YOUR RSVP IS CONFIRMED',
    weddingDate,
    '',
    'We have you down for:',
    '',
    ...roster.map((entry) => `  ${entry.name} — ${attendance(entry)}`),
    '',
    ...relevantVenues.flatMap((v) => [
      v.title,
      `  When   ${v.time} on ${weddingDate}`,
      `  Where  ${oneLine(v.venue)}`,
      `         ${oneLine(v.address)}`,
      `  Map    ${mapsUrl(v)}`,
      '',
    ]),
    ...(dressCode.length
      ? ['Dress code', ...dressCode.map((g) => `  ${g.label}: ${oneLine(g.lines)}`), '']
      : []),
    `Need to change something? Call or text us at ${contactPhone}.`,
    '',
    'We look forward to celebrating with you.',
    '',
    'With love,',
    couple,
    '',
    '----------------------------------------',
    `Sent to ${group.email} because you RSVP'd at pookiesparty.com.`,
    'This is an automated message. Please do not reply to this email.',
  ].join('\n')

  const head = venues
    .map(
      (v) =>
        `<td align="center" style="padding:0 0 8px;width:84px;font-family:${UI};font-size:10px;letter-spacing:1.4px;text-transform:uppercase;color:${RUST};">${escape(v.title)}</td>`,
    )
    .join('')

  const rosterRows = people
    .map(
      (person) => `
                <tr>
                  <td style="padding:10px 0;border-top:1px solid #d9bfa3;font-family:${UI};font-size:15px;font-weight:500;color:${INK};">${escape(person.name)}</td>
                  ${venues
                    .map((v) =>
                      attends(person, v.key)
                        ? `<td align="center" style="padding:10px 0;border-top:1px solid #d9bfa3;font-family:${UI};font-size:15px;color:${INK};">&#10003;<span style="display:none;"> ${escape(v.title)}</span></td>`
                        : `<td align="center" style="padding:10px 0;border-top:1px solid #d9bfa3;font-family:${UI};font-size:15px;color:#b9a088;">&mdash;</td>`,
                    )
                    .join('')}
                </tr>`,
    )
    .join('')

  const venueBlocks = relevantVenues
    .map(
      (v) => `
              <tr>
                <td align="center" style="padding:30px 0 0;">${img(`${v.key}.png`, 260, '', 'margin:0 auto;')}</td>
              </tr>
              <tr>
                <td style="padding:10px 0 0;">
                  ${p(`margin-bottom:10px;font-family:${SCRIPT};font-size:44px;line-height:1.1;color:${OLIVE};`, escape(v.title))}
                  ${label('When', RUST)}
                  ${p(`margin-bottom:14px;font-family:${UI};font-size:15px;text-transform:uppercase;color:${RUST};`, `${escape(v.time)} on ${escape(weddingDate)}`)}
                  ${label('Where', RUST)}
                  ${p(`font-family:${UI};font-size:15px;line-height:1.35;text-transform:uppercase;color:${RUST};`, escape(oneLine(v.venue)))}
                  ${p(`margin-top:4px;font-family:${UI};font-size:13px;line-height:1.45;color:${RUST};`, escape(oneLine(v.address)))}
                  ${p(`margin-top:10px;font-family:${UI};font-size:11px;letter-spacing:1.4px;text-transform:uppercase;`, `<a href="${escape(mapsUrl(v))}" style="color:${OLIVE};">Open in Maps &rarr;</a>`)}
                </td>
              </tr>`,
    )
    .join('')

  const dressCodeCard = dressCode.length
    ? `
        <!-- dress code: the orange card, outfit drawings on top -->
        <tr>
          <td align="center" style="background:${ORANGE};padding:34px 24px 36px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="padding:0 6px;">${img('outfit-man.png', 62)}</td>
              <td style="padding:0 6px;">${img('outfit-woman.png', 64)}</td>
            </tr></table>
            ${p(`margin-top:16px;font-family:${SCRIPT};font-size:44px;line-height:1.1;color:${CREAM};`, 'Dress Code')}
            ${dressCode
              .map(
                (g) => `
            ${p(`margin-top:14px;font-family:${UI};font-size:13px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:${CREAM};`, escape(g.label))}
            ${p(`margin-top:4px;font-family:${UI};font-size:11px;line-height:1.6;letter-spacing:1.4px;text-transform:uppercase;color:${CREAM};`, g.lines.map(escape).join('<br>'))}`,
              )
              .join('')}
          </td>
        </tr>`
    : ''

  const html = `
<style>
  @font-face{font-family:'Imperial Script';font-style:normal;font-weight:400;src:url('${FONT_ORIGIN}/imperial-script-400-latin.woff2') format('woff2');}
  @font-face{font-family:'Montserrat';font-style:normal;font-weight:300 700;src:url('${FONT_ORIGIN}/montserrat-var-latin.woff2') format('woff2');}
</style>
${preheader(`${firstNames}, we can't wait to see you. Times, addresses and dress code inside.`)}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${PAGE};margin:0;padding:0;">
  <tr>
    <td align="center" style="padding:16px 10px 28px;">

      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:100%;max-width:600px;">

        <!-- hero: olive card, the couple drawing and their names, as the site opens -->
        <tr>
          <td align="center" style="background:${OLIVE};padding:40px 24px 36px;">
            ${img('couple.png', 170, '', 'margin:0 auto 6px;')}
            ${img('wordmark.png', 300, couple, `margin:0 auto;font-family:${SCRIPT};font-size:40px;line-height:1.1;color:${CREAM};`)}
            ${p(`margin-top:18px;font-family:${UI};font-size:12px;letter-spacing:2.4px;text-transform:uppercase;color:${CREAM};`, 'Your RSVP is confirmed')}
            ${p(`margin-top:8px;font-family:${UI};font-size:12px;letter-spacing:2.4px;text-transform:uppercase;color:${CREAM};`, escape(weddingDate))}
          </td>
        </tr>

        <!-- details: who is coming to what, then each event they are coming to -->
        <tr>
          <td style="background:${CREAM};padding:34px 28px 38px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
              <tr><td style="padding:0 0 10px;">${label('We have you down for', RUST)}</td></tr>
              <tr>
                <td>
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                    <tr><td></td>${head}</tr>${rosterRows}
                  </table>
                </td>
              </tr>
              ${venueBlocks}
            </table>
          </td>
        </tr>
${dressCodeCard}
        <!-- sign-off: the Thanks card -- brown card, cream type -->
        <tr>
          <td align="center" style="background:${BROWN};padding:34px 26px 36px;">
            ${p(`font-family:${UI};font-size:13px;line-height:1.6;color:${CREAM};`, `Need to change something? Call or text us at <strong style="white-space:nowrap;">${escape(contactPhone)}</strong>.`)}
            ${p(`margin-top:20px;font-family:${SCRIPT};font-size:36px;line-height:1.15;color:${CREAM};`, 'We look forward to celebrating with you.')}
            ${img('signature.png', 46, '', 'margin:22px auto 10px;')}
            ${p(`font-family:${UI};font-size:11px;letter-spacing:2.4px;text-transform:uppercase;color:${CREAM};`, `With love,<br>${escape(couple)}`)}
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px auto 0;"><tr>
              <td style="border:1px solid ${CREAM};padding:11px 22px;">
                <a href="${SITE_ORIGIN}" style="font-family:${UI};font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${CREAM};text-decoration:none;">View the invitation</a>
              </td>
            </tr></table>
          </td>
        </tr>

        <!-- why this arrived, and that replies go nowhere -->
        <tr>
          <td align="center" style="padding:22px 24px 8px;font-family:${UI};font-size:11px;line-height:1.6;color:${MUTED};">
            Sent to ${escape(group.email)} because you RSVP'd at pookiesparty.com.<br>
            This is an automated message &mdash; please do not reply.
          </td>
        </tr>

      </table>

    </td>
  </tr>
</table>`.trim()

  return { subject, html, text }
}
