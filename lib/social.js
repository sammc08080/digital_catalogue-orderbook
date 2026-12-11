// Turns what was typed in the Brand Page into a working link (or null)

export function whatsappLink(v) {
  const s = String(v || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  const digits = waNumber(s);
  return digits ? 'https://wa.me/' + digits : null;
}

// Any way a number is typed -> 91XXXXXXXXXX
// 98765 43210 / 919876543210 / +91 98765-43210 / 09876543210 / 0091 9876543210
export function waNumber(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  return d.length >= 11 ? d : null;
}

function handleLink(v, base) {
  const s = String(v || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^(www\.)?[a-z]+\.(com|be)\//i.test(s)) return 'https://' + s;
  return base + s.replace(/^@/, '');
}

export const instagramLink = (v) => handleLink(v, 'https://instagram.com/');
export const facebookLink = (v) => handleLink(v, 'https://facebook.com/');
export function youtubeLink(v) {
  const s = String(v || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s) || /^(www\.)?youtu/i.test(s)) return /^https?:/i.test(s) ? s : 'https://' + s;
  return 'https://youtube.com/@' + s.replace(/^@/, '');
}
