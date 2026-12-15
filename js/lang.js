// English or Hebrew for the words on screen. L (or the button on the start screen) switches; the choice is remembered.
// Elements with data-he="..." get that Hebrew HTML instead of their English one.
let lang = 'en';
try { lang = localStorage.getItem('tlv-mayhem-lang') === 'he' ? 'he' : 'en'; } catch { /* private mode */ }
const listeners = [];

export const isHe = () => lang === 'he';
// t('English', 'עברית'): the text for the language in use
export const t = (en, he) => (lang === 'he' && he ? he : en);

export function setLang(l, doc = globalThis.document) {
  lang = l === 'he' ? 'he' : 'en';
  try { localStorage.setItem('tlv-mayhem-lang', lang); } catch { /* ignore */ }
  if (doc) apply(doc);
  for (const f of listeners) f(lang);
}
export const toggleLang = (doc) => setLang(lang === 'he' ? 'en' : 'he', doc);
export const onLang = (f) => listeners.push(f);

export function apply(doc) {
  for (const el of doc.querySelectorAll('[data-he]')) {
    if (el.dataset.en === undefined) el.dataset.en = el.innerHTML;
    el.innerHTML = lang === 'he' ? el.dataset.he : el.dataset.en;
  }
  for (const id of ['mission', 'toast', 'hint', 'iprompt', 'banner']) { const el = doc.getElementById(id); if (el) el.dir = lang === 'he' ? 'rtl' : 'ltr'; }
  const card = doc.querySelector('#start .card');
  if (card) card.dir = lang === 'he' ? 'rtl' : 'ltr';
  doc.documentElement.lang = lang;
}
