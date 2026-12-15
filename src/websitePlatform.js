// "Websites" that are really a page on someone else's platform: a
// marketplace shop (Tokopedia, Shopee...), a social profile (Instagram,
// Facebook...) or a link-in-bio / short link (Linktree, wa.me, bit.ly...).
// Google Maps lists them as the website, but for selling a website the
// business has none of its own yet. Same rule as the HRIS backoffice
// (app/Support/WebsitePlatform.php).
const PLATFORM_HOSTS = [
  // marketplace
  'tokopedia.', 'tk.tokopedia.', 'tokopedia.link', 'shopee.', 'shp.ee', 'id.shp.ee',
  'bukalapak.', 'lazada.', 'blibli.', 'olx.', 'gofood.', 'grab.',
  // social
  'instagram.', 'l.instagram.', 'facebook.', 'fb.', 'tiktok.', 'twitter.', 'x.com', 'youtube.', 'linkedin.',
  // link-in-bio / short links
  'linktr.ee', 'taplink.cc', 'lynk.id', 's.id', 'heylink.me', 'bio.link', 'beacons.ai', 'msha.ke', 'wa.me', 'api.whatsapp.', 'whatsapp.', 'bit.ly', 'goo.gl', 'g.page', 'google.', 'business.site', 'wa.link',
  // free page builders (no own domain)
  'sites.google.', 'business.google.', 'desty.page', 'contact.page', 'localo.site', 'blogspot.', 'taplink.id', 'linkr.bio', 'carrd.co',
];

export function isPlatformUrl(url) {
  if (!url) return false;
  let host;
  try {
    host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase();
  } catch {
    return false;
  }
  host = host.replace(/^(www|m)\./, '');
  return PLATFORM_HOSTS.some((p) => (p.endsWith('.') ? host.startsWith(p) : host === p || host.endsWith(`.${p}`)));
}

/** Does this URL count as the business having its own website? */
export const countsAsWebsite = (url) => Boolean(url) && !isPlatformUrl(url);

// Friendly names for the "Hanya <platform>" website status.
const PLATFORM_NAMES = [
  ['tokopedia', 'Tokopedia'], ['shopee', 'Shopee'], ['shp.ee', 'Shopee'], ['bukalapak', 'Bukalapak'], ['lazada', 'Lazada'],
  ['blibli', 'Blibli'], ['olx', 'OLX'], ['gofood', 'GoFood'], ['grab', 'GrabFood'],
  ['instagram', 'Instagram'], ['facebook', 'Facebook'], ['fb.', 'Facebook'], ['tiktok', 'TikTok'], ['twitter', 'X/Twitter'],
  ['x.com', 'X/Twitter'], ['youtube', 'YouTube'], ['linkedin', 'LinkedIn'],
  ['linktr.ee', 'Linktree'], ['taplink', 'Taplink'], ['lynk.id', 'Lynk.id'], ['s.id', 's.id'], ['heylink', 'Heylink'],
  ['bio.link', 'Bio.link'], ['beacons', 'Beacons'], ['msha.ke', 'Milkshake'], ['linkr.bio', 'Linkr'], ['carrd', 'Carrd'],
  ['wa.me', 'WhatsApp'], ['wa.link', 'WhatsApp'], ['whatsapp', 'WhatsApp'], ['bit.ly', 'link Bitly'],
  ['sites.google', 'Google Sites'], ['business.google', 'Google Business Profile'], ['business.site', 'Google Business Profile'],
  ['g.page', 'Google Maps'], ['goo.gl', 'Google Maps'], ['google.', 'Google'], ['desty.page', 'Desty Page'],
  ['contact.page', 'Contact.page'], ['localo.site', 'Localo'], ['blogspot', 'Blogspot'],
];

export function platformName(url) {
  const u = String(url || '').toLowerCase();
  return PLATFORM_NAMES.find(([key]) => u.includes(key))?.[1] || 'platform lain';
}
