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
  'linktr.ee', 'wa.me', 'api.whatsapp.', 'whatsapp.', 'bit.ly', 'goo.gl', 'g.page', 'google.', 'business.site',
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
