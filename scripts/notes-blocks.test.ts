// Markdown ↔ blocs de l'éditeur de notes : node scripts/notes-blocks.test.ts
import assert from 'node:assert/strict';
import type { Block, BlockType, NoteDoc } from '../src/types.ts';
import { mk, toMarkdown, fromMarkdown, validDoc, docOf, cloneBlocks } from '../src/features/notes/blocks.ts';
import { hideImages, restoreImages, isPastedSrc, pastedImg, analyze } from '../src/lib/markdown.ts';

/** Forme lisible d'un arbre : « type:texte », ou [« type:texte », enfants]. */
const sh = (bs: Block[]): unknown[] => bs.map(b => b.children?.length ? [`${b.type}:${b.text}`, sh(b.children)] : `${b.type}:${b.text}`);
const md = (s: string): unknown[] => sh(fromMarkdown(s).blocks);
const doc = (...blocks: Block[]): NoteDoc => ({ v: 1, blocks });
const B = (type: BlockType, text = '', kids?: Block[], x: Partial<Block> = {}): Block => mk(type, text, { ...x, ...(kids ? { children: kids } : {}) });
const round = (s: string): void => assert.equal(toMarkdown(fromMarkdown(s)), s, `aller-retour : ${JSON.stringify(s)}`);

// ---------- Allers-retours exacts ----------
for (const s of [
  '# Titre',
  '# A\n\n## B\n\n### C',
  'Un paragraphe',
  'Ligne 1\nLigne 2',
  '- a\n- b',
  '- a\n  - b\n    - c\n- d',
  '1. un\n2. deux\n3. trois',
  '- [ ] à faire\n- [x] fait\n- [/] en cours',
  '- a\n  - [ ] tâche\n  - [x] faite',
  '- puce\n1. numéro',
  '> citation',
  '> ligne 1\n> ligne 2',
  '> a\n>\n> b',
  '> [!note] encadré',
  '> [!note] encadré\n> suite',
  '```\ncode\n```',
  '```ts\nconst a = 1;\n```',
  '```\na\n\nb\n```',
  '````\n```\ndedans\n```\n````',
  '---',
  '![alt](img.png)',
  '![](a/b.png)',
  '<details><summary>Titre</summary>\n</details>',
  '<details><summary>Titre</summary>\n- a\n- b\n</details>',
  '<details><summary>A</summary>\n<details><summary>B</summary>\nx\n</details>\n</details>',
  '<details><summary>**gras**</summary>\nTexte\n\n> cité\n</details>',
  '| a | b |\n| --- | --- |\n| 1 | 2 |',
  '# T\n\npara\n\n- a\n- b\n\n> q\n\n---\n\n```\nx\n```',
  'Texte avec **gras**, *italique*, `code`, [[Note]] et [lien](https://ex.fr)',
]) round(s);

// ---------- Lecture ----------
assert.deepEqual(md(''), ['p:']);
assert.deepEqual(md('\n\n\n'), ['p:']);
assert.deepEqual(md('# a\r\n\r\nb'), ['h1:a', 'p:b']);
assert.deepEqual(md('# T\npara'), ['h1:T', 'p:para']);
assert.deepEqual(md('para\n- a'), ['p:para', 'bullet:a']);
assert.deepEqual(md('para\n> q'), ['p:para', 'quote:q']);
assert.deepEqual(md('#### pas un titre'), ['p:#### pas un titre']);
assert.deepEqual(md('#sanstitre'), ['p:#sanstitre']);
assert.deepEqual(md('1) a\n2) b'), ['number:a', 'number:b']);
assert.deepEqual(md('* a\n+ b'), ['bullet:a', 'bullet:b']);
assert.deepEqual(md('***'), ['divider:']);
assert.deepEqual(md('___'), ['divider:']);
assert.deepEqual(md('~~~py\nx\n~~~'), ['code:x']);
assert.equal(fromMarkdown('~~~py\nx\n~~~').blocks[0].lang, 'py');
assert.deepEqual(md('```\nnon fermé'), ['code:non fermé']);
assert.deepEqual(md('<details><summary>S</summary>\nx'), [['toggle:S', ['p:x']]]);
{
  const [t, d, x] = fromMarkdown('- [ ] a\n- [x] b\n- [X] c\n- [/] d').blocks;
  assert.equal(t.type, 'todo'); assert.ok(!t.checked && !t.doing);
  assert.equal(d.checked, true); assert.equal(x.checked, true);
  assert.equal(fromMarkdown('- [/] d').blocks[0].doing, true);
}

// ---------- Listes imbriquées ----------
assert.deepEqual(md('- a\n  - b\n  - c\n- d'), [['bullet:a', ['bullet:b', 'bullet:c']], 'bullet:d']);
// Indentation de 4 espaces : b et c sont frères sous a (et non c enfant de b).
assert.deepEqual(md('- a\n    - b\n    - c\n- d'), [['bullet:a', ['bullet:b', 'bullet:c']], 'bullet:d']);
assert.deepEqual(md('- a\n    - b\n        - c\n    - d'), [['bullet:a', [['bullet:b', ['bullet:c']], 'bullet:d']]]);
assert.equal(toMarkdown(fromMarkdown('- a\n    - b\n    - c\n- d')), '- a\n  - b\n  - c\n- d');
assert.deepEqual(md('- a\n\t- b\n\t- c'), [['bullet:a', ['bullet:b', 'bullet:c']]]);
assert.deepEqual(md('  - a\n  - b'), ['bullet:a', 'bullet:b']);
assert.deepEqual(md('- a\n      - b\n  - c'), [['bullet:a', ['bullet:b', 'bullet:c']]]);
assert.deepEqual(md('1. a\n   - b\n2. c'), [['number:a', ['bullet:b']], 'number:c']);
assert.deepEqual(md('- a\n  - b\n\n- c'), [['bullet:a', ['bullet:b']], 'bullet:c']);

// ---------- Écriture ----------
assert.equal(toMarkdown(doc(mk('p'), B('h1', 'T'), mk('p'))), '# T');
assert.equal(toMarkdown(doc(mk('p'))), '');
assert.equal(toMarkdown(doc(B('number', 'a'), B('number', 'b'), B('bullet', 'c'), B('number', 'd'))), '1. a\n2. b\n- c\n1. d');
assert.equal(toMarkdown(doc(B('number', 'a'), B('p', 'x'), B('number', 'b'))), '1. a\n\nx\n\n1. b');
assert.equal(toMarkdown(doc(B('bullet', 'a', [B('number', 'x'), B('number', 'y')]))), '- a\n  1. x\n  2. y');
assert.equal(toMarkdown(doc(B('todo', 'a', undefined, { checked: true }), B('todo', 'b', undefined, { doing: true }))), '- [x] a\n- [/] b');
assert.equal(toMarkdown(doc(B('divider', 'ignoré'))), '---');
assert.equal(toMarkdown(doc(B('code', 'a ``` b'))), '````\na ``` b\n````');
assert.equal(toMarkdown(doc(B('code', 'x', undefined, { lang: 'js' }))), '```js\nx\n```');
assert.equal(toMarkdown(doc(B('toggle', 'T', [mk('p'), B('p', 'x')]))), '<details><summary>T</summary>\nx\n</details>');
assert.equal(toMarkdown(doc(B('callout', 'a\n\nb'))), '> [!note] a\n>\n> b');
// Image : un « ] » dans le texte ou un espace / « ) » dans le chemin couperait la relecture.
{
  const s = toMarkdown(doc(B('image', 'a]b', undefined, { src: 'mon image (1).png' })));
  assert.equal(s, '![a b](mon%20image%20(1%29.png)');
  const [img] = fromMarkdown(s).blocks;
  assert.equal(img.type, 'image'); assert.equal(img.text, 'a b'); assert.equal(img.src, 'mon%20image%20(1%29.png');
  assert.equal(toMarkdown(doc(B('image', 'x'))), '![x]()');
}
// Toujours relisible : écrire, relire, réécrire donne le même texte.
{
  const d = doc(
    B('h2', 'Plan'),
    B('bullet', 'a', [B('todo', 'b', [B('bullet', 'c')], { checked: true }), B('number', 'd')]),
    B('quote', 'q\nr'), B('callout', 'c'), B('divider'), B('code', '```\nx', undefined, { lang: 'md' }),
    B('toggle', 'T', [B('h3', 'dedans'), B('bullet', 'e', [B('bullet', 'f')]), B('toggle', 'U', [B('p', 'z')])]),
    B('image', 'logo', undefined, { src: 'x.png' }), B('p', 'fin'),
  );
  const once = toMarkdown(d), back = fromMarkdown(once);
  assert.equal(toMarkdown(back), once);
  assert.deepEqual(sh(back.blocks), sh(d.blocks));
}

// ---------- Validation ----------
{
  const good = doc(B('p', 'a'), B('bullet', 'b', [B('bullet', 'c')]), B('code', 'x', undefined, { lang: 'c++' }));
  assert.ok(validDoc(good));
  assert.ok(!validDoc(null));
  assert.ok(!validDoc({ v: 2, blocks: [] }));
  assert.ok(!validDoc({ v: 1, blocks: 'x' }));
  assert.ok(!validDoc({ v: 1, blocks: [{ id: 'a"><script>', type: 'p', text: '' }] }));
  assert.ok(!validDoc({ v: 1, blocks: [{ id: 'a', type: 'video', text: '' }] }));
  assert.ok(!validDoc({ v: 1, blocks: [{ id: 'a', type: 'p' }] }));
  assert.ok(!validDoc({ v: 1, blocks: [{ id: 'a', type: 'code', text: '', lang: 'js onload' }] }));
  assert.ok(!validDoc({ v: 1, blocks: [{ id: 'a', type: 'p', text: '', children: 'x' }] }));
  assert.ok(!validDoc({ v: 1, blocks: [{ id: 'a', type: 'p', text: '', children: [{ id: 'b c', type: 'p', text: '' }] }] }));
  assert.ok(!validDoc({ v: 1, blocks: [{ id: 'x'.repeat(65), type: 'p', text: '' }] }));
  assert.ok(validDoc({ v: 1, blocks: [] }));
  // docOf : le doc enregistré tant qu'il correspond au texte, sinon le texte relu.
  const body = toMarkdown(good);
  assert.equal(docOf({ body, doc: good }), good);
  assert.notEqual(docOf({ body: body + '\n\nautre', doc: good }), good);
  assert.deepEqual(sh(docOf({ body: '# X', doc: good }).blocks), ['h1:X']);
  assert.deepEqual(sh(docOf({ body: '# X', doc: { v: 1, blocks: [{ id: 'bad id', type: 'h1', text: 'X' }] } as NoteDoc }).blocks), ['h1:X']);
  assert.deepEqual(sh(docOf({ body: 'a', doc: undefined }).blocks), ['p:a']);
}

// ---------- Copie ----------
{
  const src = [B('bullet', 'a', [B('bullet', 'b', [B('bullet', 'c')])]), B('p', 'x')];
  const ids = (bs: Block[]): string[] => bs.flatMap(b => [b.id, ...ids(b.children ?? [])]);
  const cp = cloneBlocks(src);
  assert.deepEqual(sh(cp), sh(src));
  assert.equal(new Set([...ids(src), ...ids(cp)]).size, ids(src).length * 2);
  cp[0].children![0].text = 'changé';
  assert.equal(src[0].children![0].text, 'b');
  assert.ok(validDoc(doc(...cp)));
  assert.equal(new Set(Array.from({ length: 500 }, () => mk('p').id)).size, 500);
}

// ---------- Images collées (data:) ----------
{
  const a = 'data:image/png;base64,iVBORw0KGgo=', b = 'data:image/webp;base64,UklGRg==';
  const src = `Avant\n\n![Capture](${a})\n\nEntre\n\n![](${b})`;
  round(src);
  const d = fromMarkdown(src).blocks;
  assert.equal(d[1].type, 'image'); assert.equal(d[1].src, a); assert.equal(d[3].text, '');
  // Les IA, la recherche et les extraits voient des repères courts ; une réécriture les rend.
  const hid = hideImages(src);
  assert.equal(hid, 'Avant\n\n![Capture](image-collee-1)\n\nEntre\n\n![](image-collee-2)');
  assert.equal(restoreImages(hid, src), src);
  assert.equal(restoreImages('Neuf\n\n![](image-collee-2)\n\n![x](image-collee-9)', src), `Neuf\n\n![](${b})\n\n![x](image-collee-9)`);
  assert.equal(hideImages('rien ici'), 'rien ici');
  // Seuls les data: d'image en base64 sont affichés ; le reste n'est jamais chargé.
  assert.ok(isPastedSrc(a) && !isPastedSrc('data:text/html;base64,PGI+') && !isPastedSrc('https://x.y/i.png') && !isPastedSrc(a + '"onerror=1'));
  assert.equal(pastedImg('a"<b', a), `<img class="note-img" src="${a}" alt="a&quot;&lt;b" draggable="false">`);
  assert.equal(pastedImg('x', 'https://x.y/i.png'), null);
  assert.equal(analyze(`![](${a})\nPremière ligne`).snippet, 'Première ligne');
}

console.log('notes-blocks : ok');
