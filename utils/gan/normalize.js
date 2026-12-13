'use strict';
// Prepares a message for the filter. The filter checks three versions of the text:
//   plain    : cleaned text, lookalike letters mapped to Latin, lowercase
//   squeezed : plain text with spaces and punctuation removed, so "i n s t a" becomes "insta"
//   words    : plain text with number-for-letter swaps undone, so "1nsta" becomes "insta"
const LOOKALIKES = {
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'і': 'i', 'ј': 'j', 'ѕ': 's',
  'ο': 'o', 'α': 'a', 'ν': 'v', 'ρ': 'p', 'κ': 'k', 'ι': 'i', 'τ': 't'
};
const SWAPS = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's' };
const SEPARATORS = /[\s._\-*|/\\,:;'"`~+()[\]{}<>!?]+/g;

function clean(text) {
  // Remove invisible characters (zero-width spaces, joiners, byte-order marks, soft hyphens) before anything else.
  let out = String(text || '').normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase();
  out = out.replace(/[\u0430\u0435\u043e\u0440\u0441\u0443\u0445\u0456\u0458\u0455\u03bf\u03b1\u03bd\u03c1\u03ba\u03b9\u03c4]/g, ch => LOOKALIKES[ch] || ch);
  return out.replace(/\s+/g, ' ').trim();
}

function normalize(text) {
  const plain = clean(text);
  const squeezed = plain.replace(SEPARATORS, '');
  const words = plain.replace(/[013457@$]/g, ch => SWAPS[ch]);
  return { plain, squeezed, words };
}

module.exports = { normalize, clean };
