import { describe, expect, it } from 'vitest';

import { countEmailLike, countIpv4, countIpv6, countPresent, decodeHtml } from '../../support/leaks.js';

describe('leak detectors', () => {
  it('decodes every HTML5 reference once, leaving markup as text', () => {
    expect(decodeHtml('a&commat;b&period;test &#64; &amp;#64; <b>x</b> </textarea>y')).toBe('a@b.test @ &#64; <b>x</b> >y');
  });

  it('counts e-mail-like strings but not retina media names', () => {
    expect(countEmailLike('write to a@b.test or first.last+tag@mail.example.test')).toBe(2);
    expect(countEmailLike('2025/03/photo@2x.jpg and icon@3x.PNG')).toBe(0);
  });

  it('counts IPv4 addresses, not dates or versions', () => {
    expect(countIpv4('from 192.0.2.1 and 198.51.100.4')).toBe(2);
    expect(countIpv4('2025-03-11 11:00:00, WordPress/6.5, 1.2.3, 1.2.3.4.5')).toBe(0);
  });

  it('counts IPv6 addresses, not times or bare double colons', () => {
    expect(countIpv6('2001:db8::7 and 2001:0db8:0000:0000:0000:ff00:0042:8329 and ::1')).toBe(3);
    expect(countIpv6('2025-03-11 11:00:00, a::before, std::vector, 12:30')).toBe(0);
  });

  it('counts known values present verbatim, ignoring empty ones', () => {
    expect(countPresent('{"x":"jane@example.test"}', ['jane@example.test', '', 'john@example.test'])).toBe(1);
  });
});
