import { describe, expect, test } from 'vitest'
import { renderConfirmation } from './renderConfirmation.js'

const details = {
  couple: 'Marco & Alessandra',
  weddingDate: 'March 14, 2027',
  contactPhone: '+63 917 555 0100',
  venues: [
    {
      key: 'ceremony',
      title: 'Ceremony',
      time: '3:30PM',
      venue: ['Santuario de', 'San Antonio Parish'],
      address: ['3117 McKinley Rd, Forbes Park,', 'Makati City'],
    },
    {
      key: 'reception',
      title: 'Reception',
      time: '5:30PM',
      venue: ['Manila Polo Club'],
      address: ['35 McKinley Rd, Forbes Park,', 'Makati City'],
    },
  ],
}

const person = (name, ceremony = true, reception = true) => ({
  name,
  attending_ceremony: ceremony,
  attending_reception: reception,
})

const group = (...people) => ({ email: 'ana@example.com', people })

describe('renderConfirmation', () => {
  test('the subject names the couple so it is findable in a crowded inbox', () => {
    const { subject } = renderConfirmation(group(person('Ana Cruz')), details)

    expect(subject).toContain('Marco & Alessandra')
  })

  test('every person sharing the address is listed by name', () => {
    const { text, html } = renderConfirmation(
      group(person('Ana Cruz'), person('Ben Cruz'), person('Cara Cruz')),
      details,
    )

    for (const name of ['Ana Cruz', 'Ben Cruz', 'Cara Cruz']) {
      expect(text).toContain(name)
      expect(html).toContain(name)
    }
  })

  test('each person shows which events they are attending', () => {
    const { text } = renderConfirmation(
      group(person('Ana Cruz', true, true), person('Ben Cruz', true, false)),
      details,
    )

    expect(text).toMatch(/Ana Cruz[^\n]*Ceremony[^\n]*Reception/)
    expect(text).toMatch(/Ben Cruz[^\n]*Ceremony/)
    expect(text).not.toMatch(/Ben Cruz[^\n]*Reception/)
  })

  test('venue details appear for an event someone in the group is attending', () => {
    const { text } = renderConfirmation(group(person('Ana Cruz', true, false)), details)

    expect(text).toContain('Santuario de')
    expect(text).toContain('3:30PM')
    expect(text).toContain('3117 McKinley Rd, Forbes Park,')
  })

  test('venue details are omitted for an event nobody in the group is attending', () => {
    const { text, html } = renderConfirmation(group(person('Ana Cruz', true, false)), details)

    expect(text).not.toContain('Manila Polo Club')
    expect(html).not.toContain('Manila Polo Club')
  })

  test('the wedding date is included', () => {
    const { text } = renderConfirmation(group(person('Ana Cruz')), details)

    expect(text).toContain('March 14, 2027')
  })

  test('the footer carries the contact number for corrections', () => {
    const { text, html } = renderConfirmation(group(person('Ana Cruz')), details)

    expect(text).toContain('+63 917 555 0100')
    expect(html).toContain('+63 917 555 0100')
  })

  test('a plain text alternative is always produced alongside the html', () => {
    const { text, html } = renderConfirmation(group(person('Ana Cruz')), details)

    expect(text.length).toBeGreaterThan(0)
    expect(text).not.toContain('<')
    expect(html).toContain('<')
  })

  test('the do-not-reply notice sits in the footer, after the sign-off', () => {
    const { html, text } = renderConfirmation(group(person('Ana Cruz')), details)

    expect(html).toMatch(/do not reply/i)
    expect(text).toMatch(/do not reply/i)
    // Not first: the first body text becomes the inbox preview line.
    expect(html.search(/do not reply/i)).toBeGreaterThan(html.indexOf('With love'))
  })

  test('the subject is final copy with the short date and the couple', () => {
    const { subject } = renderConfirmation(group(person('Ana Cruz')), details)

    expect(subject).toBe("You're on the list for March 14 — Marco & Alessandra")
    expect(subject).not.toMatch(/test/i)
  })

  test('a hidden preheader greets everyone at the address by first name', () => {
    const { html } = renderConfirmation(
      group(person('Ana Cruz'), person('Ben Cruz'), person('Cara Cruz')),
      details,
    )

    const preheader = html.match(/<div style="display:none;[^>]*>([^<]*)<\/div>/)
    expect(preheader?.[1]).toMatch(/^Ana, Ben and Cara, we can't wait to see you\./)
    // It must come before any visible text, or it is not what the inbox shows.
    expect(html.indexOf('display:none')).toBeLessThan(html.indexOf('Your RSVP is confirmed'))
  })

  test('the dress code appears in both versions when provided', () => {
    const dressCode = [
      { label: 'Gentlemen', lines: ['Barong Tagalog with', 'black pants'] },
      { label: 'Ladies', lines: ['Long gowns in any color.', 'No black & white dresses.'] },
    ]
    const { html, text } = renderConfirmation(group(person('Ana Cruz')), { ...details, dressCode })

    expect(text).toContain('Gentlemen: Barong Tagalog with black pants')
    expect(html).toContain('No black &amp; white dresses.')
    expect(html).toContain('outfit-man.png')
  })

  test('each event links to a map of its venue', () => {
    const { html, text } = renderConfirmation(group(person('Ana Cruz', true, false)), details)

    expect(text).toContain('https://maps.google.com/?q=Santuario%20de%20San%20Antonio%20Parish')
    expect(html).toContain('Open in Maps')
  })

  test('artwork is PNG on the site, since mail clients do not show SVG', () => {
    const { html } = renderConfirmation(group(person('Ana Cruz')), details)

    const sources = [...html.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1])
    expect(sources.length).toBeGreaterThan(0)
    // The canonical www host: the bare domain redirects.
    for (const src of sources) {
      expect(src).toMatch(/^https:\/\/www\.pookiesparty\.com\/email\/[\w-]+\.png$/)
    }
  })

  test('the hero names image falls back to the couple as alt text', () => {
    const { html } = renderConfirmation(group(person('Ana Cruz')), details)

    expect(html).toMatch(/wordmark\.png" width="\d+" alt="Marco &amp; Alessandra"/)
  })

  test('the attendance grid ticks only the events each guest chose', () => {
    const { html } = renderConfirmation(group(person('Ben Cruz', false, true)), details)

    const row = html.slice(html.indexOf('Ben Cruz'))
    const cells = row.slice(0, row.indexOf('</tr>'))
    expect(cells.indexOf('&mdash;')).toBeGreaterThan(-1)
    expect(cells.indexOf('&mdash;')).toBeLessThan(cells.indexOf('&#10003;'))
  })

  test('the letter is signed off by the couple', () => {
    const { html, text } = renderConfirmation(group(person('Ana Cruz')), details)

    expect(html).toContain('With love')
    expect(html).toContain('Marco &amp; Alessandra')
    expect(text).toMatch(/With love,\nMarco & Alessandra\n/)
  })

  test('html special characters in a guest name cannot break out into markup', () => {
    const { html } = renderConfirmation(group(person('<script>alert(1)</script>')), details)

    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
  })
})
