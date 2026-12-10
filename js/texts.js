// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright © 2026 Daniel Pérez and contributors
// The client's texts by language. The languages the client ships are imported here (es, en); the game that uses it
// can pick the language and change any text from its configuration (see configureTexts).
import es from '../languages/es.js';
import en from '../languages/en.js';

const LANGUAGES = { es, en };
// "?lang=en" in the address wins over what the game asks for: it is there to try out a language.
// Outside a browser (a bot or a test that uses session.js and net.js with Node) there is no page: it is 'en'.
// In a browser the page's own lang attribute is the default until the game file asks for a language.
const IN_BROWSER = typeof document !== 'undefined' && typeof location !== 'undefined';
const REQUESTED = IN_BROWSER ? (new URLSearchParams(location.search).get('lang') || '').slice(0, 2).toLowerCase() : '';
const FORCED = LANGUAGES[REQUESTED] ? REQUESTED : null;
const PREFERRED = (IN_BROWSER ? document.documentElement.lang || navigator.language || 'en' : 'en').slice(0, 2).toLowerCase();
let language = FORCED || (LANGUAGES[PREFERRED] ? PREFERRED : 'en');
let gameTexts = {};            // the game's own texts: they win over the language's

/** Language in use ('es', 'en'). */
export function currentLanguage() { return language; }

/**
 * Text of a key, with its data: t('hud.bagCount', {n: 3}). If the forms "key#one" and "key#other" exist, one
 * is picked by the datum n. An unknown key is returned as is, so the gap shows.
 */
export function t(key, data = {}) {
  const form = `${key}#${data.n === 1 ? 'one' : 'other'}`;
  const table = LANGUAGES[language];
  const text = gameTexts[form] ?? gameTexts[key] ?? table[form] ?? table[key] ?? en[form] ?? en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (whole, name) => (name in data ? String(data[name]) : whole));
}

/** Puts the page's texts in place: data-t (content), data-t-aria (aria-label), data-t-title (title),
 *  data-t-placeholder. */
export function applyTexts(root = IN_BROWSER ? document : null) {
  if (!root) return;
  for (const e of root.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  for (const e of root.querySelectorAll('[data-t-aria]')) e.setAttribute('aria-label', t(e.dataset.tAria));
  for (const e of root.querySelectorAll('[data-t-title]')) e.title = t(e.dataset.tTitle);
  for (const e of root.querySelectorAll('[data-t-placeholder]')) e.placeholder = t(e.dataset.tPlaceholder);
  document.documentElement.lang = language;
}

/** Shows the page in a language the client ships, at once, keeping the game's texts (for the test API). */
export function useLanguage(code) {
  if (LANGUAGES[code]) language = code;
  applyTexts();
}

/** What the game asks for: {language: 'es' | 'en', texts: {key: text}}. Puts the page's texts in place again. */
export function configureTexts({ language: code, texts } = {}) {
  const requested = code ? code.slice(0, 2).toLowerCase() : null;
  if (!FORCED && requested && LANGUAGES[requested]) language = requested;
  // The game's own texts are written in its language: if another one is forced, they are not applied.
  gameTexts = texts && typeof texts === 'object' && (!FORCED || FORCED === requested) ? texts : {};
  applyTexts();
}
