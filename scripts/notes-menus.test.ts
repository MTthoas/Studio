// Coloration du Markdown, mise en forme en ligne et liens de l'éditeur de notes (menus.ts) : node scripts/notes-menus.test.ts
import assert from 'node:assert/strict';
import type { BlockType } from '../src/types.ts';
import { live, hasMarks, WRAP, wrapped, stripRange, linkFor, kindOf, KINDS, SLASH } from '../src/features/notes/menus.ts';

/** Texte visible d'un HTML produit par `live` (ce que le navigateur met dans textContent). */
const text = (h: string): string => h.replace(/<br>$/, '').replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// ---------- live : le texte reste exactement le même (le curseur est remis par offsets) ----------
for (const s of [
  '', 'simple', 'a **gras** b', '*it*', '***les deux***', '`a<b>&c`', '~~barré~~ ==surligné== <u>souligné</u>',
  '[[Note]] et [[Autre|alias]]', '[lien](https://ex.fr/a?b=1&c=2)', 'voir https://ex.fr/page. fin', '#tag #tag/sous-tag a#pas',
  'a & b <c> "d" \'e\'', '**non fermé', '* pas italique *', '**a *b* c**', 'ligne 1\nligne 2', 'fin de ligne\n', '\n',
  '<script>alert(1)</script>', '[x](javascript:alert(1))', '`**pas gras**`', '2 * 3 * 4', 'émoji 🎉 **gras 🎉**',
]) assert.equal(text(live(s)), s, `live ${JSON.stringify(s)}`);

assert.match(live('a **b** c'), /<strong>.*b.*<\/strong>/);
assert.match(live('*i*'), /<em>/);
assert.match(live('`x`'), /<code class="lv-code">/);
assert.match(live('[[N]]'), /lv-wiki/);
assert.match(live('#tag'), /lv-tag/);
assert.doesNotMatch(live('a#b'), /lv-tag/);
assert.doesNotMatch(live('&#39;'), /lv-tag/);
assert.match(live('https://ex.fr'), /lv-a/);
assert.doesNotMatch(live('<script>'), /<script>/);
assert.doesNotMatch(live('`**x**`'), /<strong>/, 'pas de gras dans du code');
// Un saut de ligne final : un <br> pour que le curseur ait une ligne où aller (⇧Entrée).
assert.ok(live('a\n').endsWith('<br>'));
assert.ok(!live('a').endsWith('<br>'));
assert.ok(!live('a\nb').endsWith('<br>'));

// hasMarks : expression globale, son lastIndex ne doit pas fausser l'appel suivant.
assert.ok(hasMarks('**a**'));
assert.ok(hasMarks('**a**'));
assert.ok(hasMarks('x **a**'));
assert.ok(hasMarks('**a**'));
assert.ok(!hasMarks('texte simple'));
assert.ok(!hasMarks(''));
assert.ok(hasMarks('#tag'));
assert.ok(hasMarks('[[N]]'));

// ---------- wrapped : la sélection est-elle déjà mise en forme ? ----------
assert.equal(wrapped('a **b** c', 4, 5, WRAP.b), 'out');
assert.equal(wrapped('**b**', 0, 5, WRAP.b), 'in');
assert.equal(wrapped('abc', 1, 2, WRAP.b), null);
assert.equal(wrapped('a **b** c', 4, 5, WRAP.i), null, 'du gras n\'est pas de l\'italique');
assert.equal(wrapped('*b*', 1, 2, WRAP.i), 'out');
assert.equal(wrapped('*b*', 0, 3, WRAP.i), 'in');
assert.equal(wrapped('***b***', 3, 4, WRAP.i), 'out');
assert.equal(wrapped('***b***', 3, 4, WRAP.b), 'out');
assert.equal(wrapped('<u>x</u>', 3, 4, WRAP.u), 'out');
assert.equal(wrapped('`x`', 1, 2, WRAP.code), 'out');
assert.equal(wrapped('==x==', 0, 5, WRAP.mark), 'in');
assert.equal(wrapped('~~x~~', 2, 3, WRAP.s), 'out');
assert.equal(wrapped('****', 2, 2, WRAP.b), 'out');
assert.equal(wrapped('', 0, 0, WRAP.b), null);

// ---------- stripRange : retirer la mise en forme ----------
assert.deepEqual(stripRange('a **b** c', 4, 5), { text: 'a b c', a: 2, z: 3 });
assert.deepEqual(stripRange('a **b** c', 2, 7), { text: 'a b c', a: 2, z: 3 });
assert.deepEqual(stripRange('***b***', 3, 4), { text: 'b', a: 0, z: 1 });
assert.deepEqual(stripRange('x [lien](https://a.fr) y', 2, 22), { text: 'x lien y', a: 2, z: 6 });
assert.deepEqual(stripRange('[[Note|alias]]', 0, 14), { text: 'alias', a: 0, z: 5 });
assert.deepEqual(stripRange('[[Note]]', 0, 8), { text: 'Note', a: 0, z: 4 });
assert.deepEqual(stripRange('**a** *b*', 0, 9), { text: 'a b', a: 0, z: 3 });
assert.deepEqual(stripRange('<u>x</u> ~~y~~ ==z== `w`', 0, 24), { text: 'x y z w', a: 0, z: 7 });
assert.deepEqual(stripRange('rien', 0, 4), { text: 'rien', a: 0, z: 4 });
assert.deepEqual(stripRange('a **b** c', 0, 1), { text: 'a **b** c', a: 0, z: 1 }, 'hors de la plage : intact');

// ---------- linkFor ----------
assert.equal(linkFor('Doc', 'https://ex.fr/a b'), '[Doc](https://ex.fr/a%20b)');
assert.equal(linkFor('Doc', 'HTTP://EX.FR'), '[Doc](HTTP://EX.FR)');
assert.equal(linkFor('Site', 'ex.fr'), '[Site](https://ex.fr)');
assert.equal(linkFor('x', '  ex.fr/p?q=1  '), '[x](https://ex.fr/p?q=1)');
assert.equal(linkFor('m', 'mailto:a@b.fr'), '[m](mailto:a@b.fr)');
assert.equal(linkFor('Note', 'Note'), '[[Note]]');
assert.equal(linkFor('ici', 'Ma note'), '[[Ma note|ici]]');
assert.equal(linkFor('v1.2', 'v1.2'), '[v1.2](https://v1.2)', 'un nom qui ressemble à un domaine devient une adresse');

// ---------- Catalogue des blocs ----------
assert.equal(kindOf('h2').type, 'h2');
assert.equal(kindOf('divider' as BlockType), KINDS[0]);
assert.equal(new Set(KINDS.map(k => k.type)).size, KINDS.length);
for (const k of KINDS) assert.ok(k.label && k.keys, `type ${k.type}`);
for (const s of SLASH) {
  assert.ok(s.type || s.md || s.inline, `entrée « ${s.label} » sans action`);
  assert.ok(s.icon.startsWith('<'), `icône de « ${s.label} »`);
}
assert.ok(SLASH.some(s => s.type === 'divider'));
assert.ok(KINDS.every(k => SLASH.some(s => s.type === k.type)));

console.log('notes-menus : ok');
