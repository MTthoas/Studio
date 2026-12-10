// Opérations sur l'arbre de blocs de l'éditeur de notes (tree.ts) : node scripts/notes-tree.test.ts
import assert from 'node:assert/strict';
import type { Block, BlockType } from '../src/types.ts';
import { mk } from '../src/features/notes/blocks.ts';
import * as T from '../src/features/notes/tree.ts';

const sh = (bs: Block[]): unknown[] => bs.map(b => b.children?.length ? [`${b.type}:${b.text}`, sh(b.children)] : `${b.type}:${b.text}`);
const B = (type: BlockType, text = '', kids?: Block[], x: Partial<Block> = {}): Block => mk(type, text, { ...x, ...(kids ? { children: kids } : {}) });
/** Aucune liste d'enfants vide ne doit traîner (elle s'afficherait comme un parent sans enfant). */
const noEmpty = (bs: Block[]): void => bs.forEach(b => { assert.ok(!b.children || b.children.length > 0, `enfants vides sur ${b.type}:${b.text}`); noEmpty(b.children ?? []); });
/** La règle d'imbrication tient partout. */
const nested = (bs: Block[], p: Block | null = null): void => bs.forEach(b => { assert.ok(T.canNest(p, b), `${b.type} sous ${p?.type}`); nested(b.children ?? [], b); });
const ok = (bs: Block[]): void => { noEmpty(bs); nested(bs); };

// ---------- Règles ----------
{
  const bul = B('bullet'), p = B('p'), tog = B('toggle'), h = B('h1');
  assert.ok(T.canNest(null, p));
  assert.ok(T.canNest(tog, p) && T.canNest(tog, h) && T.canNest(tog, bul));
  assert.ok(T.canNest(bul, B('todo')) && T.canNest(bul, B('number')));
  assert.ok(!T.canNest(bul, p) && !T.canNest(bul, h) && !T.canNest(h, bul) && !T.canNest(p, bul));
  assert.ok(T.TEXTY('p') && T.TEXTY('code') && !T.TEXTY('divider') && !T.TEXTY('image'));
  const c = B('bullet', 'c'), b = B('bullet', 'b', [c]), a = B('bullet', 'a', [b]);
  assert.ok(T.within(a, c) && T.within(a, b) && !T.within(c, a) && !T.within(b, b));
}

// ---------- Parcours ----------
{
  const x = B('p', 'x'), t = B('toggle', 'T', [x]), y = B('p', 'y');
  const blocks = [t, y];
  const rs = T.walk(blocks, new Set([t.id]));
  assert.deepEqual(rs.map(r => [r.b.text, r.hid, r.parent?.text ?? null]), [['T', false, null], ['x', true, 'T'], ['y', false, null]]);
  assert.equal(rs[1].list, t.children);
  assert.equal(T.refIn(blocks, x.id)?.parent, t);
  assert.equal(T.refIn(blocks, 'absent'), undefined);
  assert.equal(T.neighbour(blocks, y, -1), x);
  assert.equal(T.neighbour(blocks, y, -1, new Set([t.id])), t);
  assert.equal(T.neighbour(blocks, t, 1, new Set([t.id])), y);
  assert.equal(T.neighbour(blocks, t, -1), null);
  assert.equal(T.neighbour(blocks, y, 1), null);
  assert.equal(T.flat(blocks), 'T\nx\ny');
}
{
  const blocks = [B('p', 'ab'), B('p', 'cd')], rs = T.walk(blocks);
  const at = (pos: number): [string, number] => { const l = T.locate(rs, pos); return [l.r.b.text, l.off]; };
  assert.deepEqual(at(0), ['ab', 0]);
  assert.deepEqual(at(2), ['ab', 2]);
  assert.deepEqual(at(3), ['cd', 0]);
  assert.deepEqual(at(5), ['cd', 2]);
  assert.deepEqual(at(99), ['cd', 2]);
}

// ---------- Retrait et insertion ----------
{
  const b = B('bullet', 'b'), a = B('bullet', 'a', [b]), blocks = [a, B('p', 'c')];
  T.removeBlock(blocks, a);
  assert.deepEqual(sh(blocks), ['bullet:b', 'p:c']);
  assert.equal(a.children, undefined);
}
{
  const b = B('bullet', 'b'), a = B('bullet', 'a', [b]), blocks = [a, B('p', 'c')];
  T.removeBlock(blocks, b);
  assert.deepEqual(sh(blocks), ['bullet:a', 'p:c']);
  noEmpty(blocks);
}
{
  // Supprimer un bloc supprime aussi ce qu'il contient (pas d'enfants orphelins remontés).
  const b = B('bullet', 'b'), a = B('bullet', 'a', [b]), blocks = [a, B('p', 'c')];
  T.removeTrees(blocks, new Set([a.id]));
  assert.deepEqual(sh(blocks), ['p:c']);
  const d = B('bullet', 'd'), cc = B('bullet', 'c', [d]), blocks2 = [cc, B('p', 'e')];
  T.removeTrees(blocks2, new Set([d.id]));
  assert.deepEqual(sh(blocks2), ['bullet:c', 'p:e']);
  noEmpty(blocks2);
  const f = B('p', 'f'), g = B('bullet', 'g', [B('bullet', 'h')]), blocks3 = [f, g];
  T.removeTrees(blocks3, new Set([f.id, g.id, g.children![0].id]));
  assert.deepEqual(sh(blocks3), []);
}
{
  const b = B('bullet', 'b'), a = B('bullet', 'a', [b]), blocks = [a];
  T.insertAfterBlock(blocks, b, [B('p', 'x')]);
  assert.deepEqual(sh(blocks), [['bullet:a', ['bullet:b']], 'p:x']);
  T.insertAfterBlock(blocks, b, [B('bullet', 'y')]);
  assert.deepEqual(sh(blocks), [['bullet:a', ['bullet:b', 'bullet:y']], 'p:x']);
  const x = B('p', 'x'), t = B('toggle', 'T', [x]), blocks2 = [t];
  T.insertAfterBlock(blocks2, x, [B('h2', 'y')]);
  assert.deepEqual(sh(blocks2), [['toggle:T', ['p:x', 'h2:y']]]);
  // Deux niveaux de liste puis un paragraphe : il remonte jusqu'à la racine.
  const c = B('bullet', 'c'), blocks3 = [B('bullet', 'a', [B('bullet', 'b', [c])])];
  T.insertAfterBlock(blocks3, c, [B('p', 'z')]);
  assert.deepEqual(sh(blocks3), [['bullet:a', [['bullet:b', ['bullet:c']]]], 'p:z']);
}

// ---------- Règle d'imbrication rétablie ----------
{
  const blocks = [B('bullet', 'a', [B('p', 'x'), B('bullet', 'y')])];
  T.normalize(blocks);
  assert.deepEqual(sh(blocks), ['bullet:a', 'p:x', 'bullet:y']);
  ok(blocks);
}
{
  const blocks = [B('bullet', 'a', [B('bullet', 'b', [B('p', 'x')])]), B('p', 'z')];
  T.normalize(blocks);
  assert.deepEqual(sh(blocks), [['bullet:a', ['bullet:b']], 'p:x', 'p:z']);
  ok(blocks);
}
{
  const blocks = [B('bullet', 'a', [B('bullet', 'b'), B('h1', 'x'), B('bullet', 'c')])];
  T.normalize(blocks);
  assert.deepEqual(sh(blocks), [['bullet:a', ['bullet:b']], 'h1:x', 'bullet:c']);
}
{
  const blocks = [B('toggle', 'T', [B('p', 'x'), B('h1', 'y'), B('bullet', 'z', [B('todo', 'w')])])];
  const before = JSON.stringify(sh(blocks));
  T.normalize(blocks);
  assert.equal(JSON.stringify(sh(blocks)), before);
  const e = B('bullet', 'e', []), blocks2 = [e];
  T.normalize(blocks2);
  assert.equal(e.children, undefined);
}

// ---------- Changement de type ----------
{
  const a = B('bullet', 'a', [B('bullet', 'b')]), blocks = [a];
  T.convert(blocks, a, 'h1');
  assert.deepEqual(sh(blocks), ['h1:a', 'bullet:b']);
  ok(blocks);
}
{
  const a = B('bullet', 'a', [B('bullet', 'b')]), blocks = [a];
  T.convert(blocks, a, 'todo');
  assert.deepEqual(sh(blocks), [['todo:a', ['bullet:b']]]);
}
{
  // Un élément imbriqué devenu paragraphe sort de la liste (il ne peut pas y rester).
  const b = B('bullet', 'b'), blocks = [B('bullet', 'a', [b, B('bullet', 'c')])];
  T.convert(blocks, b, 'p');
  assert.deepEqual(sh(blocks), ['bullet:a', 'p:b', 'bullet:c']);
  ok(blocks);
}
{
  const p = B('p', 'a\nb\n\nc'), blocks = [p];
  T.convert(blocks, p, 'h2');
  assert.equal(p.text, 'a b c');
  T.convert(blocks, p, 'quote');
  assert.equal(p.text, 'a b c');
  const q = B('quote', 'x\ny'); T.convert([q], q, 'callout'); assert.equal(q.text, 'x\ny');
  const d = B('p', 'texte'); T.convert([d], d, 'divider'); assert.equal(d.text, '');
  const t = B('todo', 'x', undefined, { checked: true, doing: true }); T.convert([t], t, 'bullet');
  assert.equal(t.checked, undefined); assert.equal(t.doing, undefined);
  const c = B('code', 'x', undefined, { lang: 'js' }); T.convert([c], c, 'p'); assert.equal(c.lang, undefined);
  const c2 = B('p', 'x'); T.convert([c2], c2, 'code', { lang: 'ts' }); assert.equal(c2.lang, 'ts');
  const tg = B('toggle', 'T', [B('p', 'x'), B('bullet', 'y')]), blocks2 = [tg];
  T.convert(blocks2, tg, 'bullet');
  assert.deepEqual(sh(blocks2), [['bullet:T', ['bullet:y']], 'p:x']);
}

// ---------- Tab, Maj+Tab ----------
{
  const a = B('bullet', 'a'), b = B('bullet', 'b'), blocks = [a, b];
  assert.equal(T.indent(blocks, b), a);
  assert.deepEqual(sh(blocks), [['bullet:a', ['bullet:b']]]);
  assert.equal(T.indent(blocks, a), null);
  assert.equal(T.indent(blocks, b), null, 'premier enfant : pas de frère précédent');
  const h = B('h1', 'h'), p = B('p', 'p'), q = B('p', 'q'), blocks2 = [h, p, B('bullet', 'l'), q];
  assert.equal(T.indent(blocks2, p), null, 'sous un titre : non');
  assert.equal(T.indent(blocks2, q), null, 'un paragraphe sous une puce : non');
  const t = B('toggle', 'T'), r = B('h2', 'r'), blocks3 = [t, r];
  assert.equal(T.indent(blocks3, r), t);
  assert.deepEqual(sh(blocks3), [['toggle:T', ['h2:r']]]);
}
{
  const c = B('bullet', 'c'), blocks = [B('bullet', 'a', [B('bullet', 'b'), c, B('bullet', 'd')])];
  assert.ok(T.outdent(blocks, c));
  // L'ordre de lecture ne change pas : d, qui suivait c, devient son enfant.
  assert.deepEqual(sh(blocks), [['bullet:a', ['bullet:b']], ['bullet:c', ['bullet:d']]]);
  assert.equal(T.flat(blocks), 'a\nb\nc\nd');
  assert.ok(!T.outdent(blocks, blocks[0]));
}
{
  const b = B('bullet', 'b'), blocks = [B('bullet', 'a', [b]), B('p', 'z')];
  assert.ok(T.outdent(blocks, b));
  assert.deepEqual(sh(blocks), ['bullet:a', 'bullet:b', 'p:z']);
  noEmpty(blocks);
}
{
  const x = B('p', 'x'), blocks = [B('toggle', 'T', [x, B('p', 'y')])];
  assert.ok(T.outdent(blocks, x));
  assert.deepEqual(sh(blocks), [['toggle:T', ['p:y']], 'p:x']);
  ok(blocks);
}
{
  const c = B('bullet', 'c'), blocks = [B('bullet', 'a', [B('bullet', 'b', [c])])];
  assert.ok(T.outdent(blocks, c));
  assert.deepEqual(sh(blocks), [['bullet:a', ['bullet:b', 'bullet:c']]]);
}

// ---------- Entrée ----------
{
  const p = B('p', 'abcdef'), blocks = [p];
  const k = T.split(blocks, p, 3)!;
  assert.deepEqual(sh(blocks), ['p:abc', 'p:def']);
  assert.deepEqual(k, { id: blocks[1].id, s: 0, e: 0 });
}
{
  const p = B('p', 'abcdef'), blocks = [p];
  T.split(blocks, p, 4, 2);
  assert.deepEqual(sh(blocks), ['p:ab', 'p:ef']);
}
{
  const b = B('todo', 'ab', undefined, { checked: true }), blocks = [b];
  T.split(blocks, b, 1);
  assert.deepEqual(sh(blocks), ['todo:a', 'todo:b']);
  assert.ok(!blocks[1].checked, 'la nouvelle tâche n\'est pas cochée');
}
{
  const h = B('h1', 'Ti'), blocks = [h];
  T.split(blocks, h, 2);
  assert.deepEqual(sh(blocks), ['h1:Ti', 'p:']);
}
{
  // Entrée au début d'un titre : une ligne vide au-dessus, le titre garde son texte et le curseur.
  const h = B('h1', 'Ti'), blocks = [h];
  assert.deepEqual(T.split(blocks, h, 0), { id: h.id, s: 0, e: 0 });
  assert.deepEqual(sh(blocks), ['p:', 'h1:Ti']);
  const l = B('bullet', 'x'), blocks2 = [l];
  T.split(blocks2, l, 0);
  assert.deepEqual(sh(blocks2), ['bullet:', 'bullet:x']);
}
{
  const e = B('bullet'), blocks = [B('bullet', 'a', [e])];
  assert.deepEqual(T.split(blocks, e, 0), { id: e.id, s: 0, e: 0 });
  assert.deepEqual(sh(blocks), ['bullet:a', 'bullet:']);
  T.split(blocks, e, 0);
  assert.deepEqual(sh(blocks), ['bullet:a', 'p:']);
  const q = B('quote'), blocks2 = [q];
  T.split(blocks2, q, 0);
  assert.deepEqual(sh(blocks2), ['p:']);
  const c = B('callout'), blocks3 = [c];
  T.split(blocks3, c, 0);
  assert.deepEqual(sh(blocks3), ['p:']);
}
{
  const t = B('toggle', 'T', [B('p', 'x')]), blocks = [t];
  const k = T.split(blocks, t, 1)!;
  assert.deepEqual(sh(blocks), [['toggle:T', ['p:', 'p:x']]]);
  assert.equal(k.id, t.children![0].id);
  const t2 = B('toggle', 'AB', [B('p', 'x')]), blocks2 = [t2];
  T.split(blocks2, t2, 1);
  assert.deepEqual(sh(blocks2), [['toggle:A', ['p:x']], 'p:B']);
}
{
  // Les enfants suivent le texte coupé : ils restent sous la ligne qui les précédait à l'écran.
  const a = B('bullet', 'ab', [B('bullet', 'c')]), blocks = [a];
  T.split(blocks, a, 1);
  assert.deepEqual(sh(blocks), ['bullet:a', ['bullet:b', ['bullet:c']]]);
  assert.equal(T.flat(blocks), 'a\nb\nc');
}
{
  const c = B('code', 'x'), blocks = [c];
  T.split(blocks, c, 1);
  assert.deepEqual(sh(blocks), ['code:x', 'p:']);
  assert.equal(T.split([], B('p'), 0), null);
}

// ---------- Retour arrière, Suppr ----------
{
  const b = B('p', 'b'), a = B('p', 'a'), blocks = [a, b];
  assert.deepEqual(T.mergeUp(blocks, b), { id: a.id, s: 1, e: 1 });
  assert.deepEqual(sh(blocks), ['p:ab']);
  assert.equal(T.mergeUp(blocks, a), null);
}
{
  const blocks = [B('h1', 'T'), B('p', 'x\ny')];
  T.mergeUp(blocks, blocks[1]);
  assert.deepEqual(sh(blocks), ['h1:Tx y']);
  const blocks2 = [B('quote', 'q'), B('p', 'x\ny')];
  T.mergeUp(blocks2, blocks2[1]);
  assert.deepEqual(sh(blocks2), ['quote:qx\ny']);
}
{
  const b = B('p', 'b'), blocks = [B('divider'), b];
  assert.deepEqual(T.mergeUp(blocks, b), { id: b.id, s: 0, e: 0 });
  assert.deepEqual(sh(blocks), ['p:b']);
}
{
  const c = B('code', 'x'), y = B('p', 'y'), blocks = [c, y];
  assert.deepEqual(T.mergeUp(blocks, y), { id: c.id, s: 1, e: 1 });
  assert.deepEqual(sh(blocks), ['code:x', 'p:y'], 'du texte ne rejoint pas un bloc de code');
  const e = B('p'), blocks2 = [B('code', 'x'), e];
  T.mergeUp(blocks2, e);
  assert.deepEqual(sh(blocks2), ['code:x']);
}
{
  const t = B('toggle', 'T', [B('p', 'x')]), y = B('p', 'y'), blocks = [t, y];
  T.mergeUp(blocks, y, new Set([t.id]));
  assert.deepEqual(sh(blocks), [['toggle:Ty', ['p:x']]], 'toggle replié : rejoint son titre');
  const t2 = B('toggle', 'T', [B('p', 'x')]), y2 = B('p', 'y'), blocks2 = [t2, y2];
  T.mergeUp(blocks2, y2);
  assert.deepEqual(sh(blocks2), [['toggle:T', ['p:xy']]]);
}
{
  const b = B('bullet', 'b', [B('bullet', 'c')]), blocks = [B('p', 'a'), b];
  T.mergeUp(blocks, b);
  assert.deepEqual(sh(blocks), ['p:ab', 'bullet:c']);
}
{
  const a = B('p', 'a'), blocks = [a, B('p', 'b')];
  assert.deepEqual(T.mergeDown(blocks, a), { id: a.id, s: 1, e: 1 });
  assert.deepEqual(sh(blocks), ['p:ab']);
  assert.equal(T.mergeDown(blocks, a), null);
  const h = B('h1', 'a'), blocks2 = [h, B('p', 'x\ny')];
  T.mergeDown(blocks2, h);
  assert.deepEqual(sh(blocks2), ['h1:ax y']);
  const p = B('p', 'a'), blocks3 = [p, B('divider'), B('p', 'z')];
  T.mergeDown(blocks3, p);
  assert.deepEqual(sh(blocks3), ['p:a', 'p:z']);
  const p2 = B('p', 'a'), blocks4 = [p2, B('code', 'x')];
  T.mergeDown(blocks4, p2);
  assert.deepEqual(sh(blocks4), ['p:a', 'code:x']);
  const p3 = B('p', 'a'), t = B('toggle', 'T', [B('p', 'x')]), blocks5 = [p3, t];
  T.mergeDown(blocks5, p3);
  assert.deepEqual(sh(blocks5), ['p:aT', 'p:x']);
}
{
  const b = B('bullet', 'b'), blocks = [B('bullet', 'a', [b])];
  assert.deepEqual(T.backspace(blocks, b), { id: b.id, s: 0, e: 0 });
  assert.deepEqual(sh(blocks), ['bullet:a', 'bullet:b']);
  T.backspace(blocks, b);
  assert.deepEqual(sh(blocks), ['bullet:a', 'p:b']);
  T.backspace(blocks, b);
  assert.deepEqual(sh(blocks), ['bullet:ab']);
  T.backspace(blocks, blocks[0]);
  assert.deepEqual(sh(blocks), ['p:ab']);
  assert.equal(T.backspace(blocks, blocks[0]), null);
}
{
  const h = B('h2', 'x'), blocks = [h];
  T.backspace(blocks, h);
  assert.deepEqual(sh(blocks), ['p:x']);
  assert.equal(T.backspace(blocks, h), null, 'premier paragraphe : rien à faire');
  const b = B('bullet', 'b'), blocks2 = [B('toggle', 'T', [b])];
  T.backspace(blocks2, b);
  assert.deepEqual(sh(blocks2), [['toggle:T', ['p:b']]]);
}

// ---------- Remplacement d'une plage (frappe, collage, couper) ----------
{
  const p = B('p', 'abc'), blocks = [p];
  assert.deepEqual(T.replaceRange(blocks, 1, 2, 'X'), { id: p.id, s: 2, e: 2 });
  assert.deepEqual(sh(blocks), ['p:aXc']);
  assert.equal(T.replaceRange([], 0, 0, 'x'), null);
}
{
  const a = B('p', 'abc'), blocks = [a, B('p', 'def')];
  assert.deepEqual(T.replaceRange(blocks, 2, 5, ''), { id: a.id, s: 2, e: 2 });
  assert.deepEqual(sh(blocks), ['p:abef']);
  const blocks2 = [B('p', 'abc'), B('h1', 'mid'), B('p', 'def')];
  T.replaceRange(blocks2, 5, 2, 'Z');
  assert.deepEqual(sh(blocks2), ['p:abZid', 'p:def']);
}
{
  // Plage qui couvre un parent et une partie de ses enfants : le reste des enfants est conservé.
  const blocks = [B('bullet', 'ab', [B('bullet', 'cd'), B('bullet', 'ef')])];
  T.replaceRange(blocks, 1, 4, '');
  assert.deepEqual(sh(blocks), [['bullet:ad', ['bullet:ef']]]);
  ok(blocks);
}
{
  const p = B('p', 'abXY'), blocks = [p];
  const k = T.replaceRange(blocks, 2, 2, 'one\n\n- a\n- b')!;
  assert.deepEqual(sh(blocks), ['p:abone', 'bullet:a', 'bullet:bXY']);
  assert.deepEqual(k, { id: blocks[2].id, s: 1, e: 1 });
}
{
  const blocks = [B('p')];
  const k = T.replaceRange(blocks, 0, 0, '# T\n\nx')!;
  assert.deepEqual(sh(blocks), ['h1:T', 'p:x']);
  assert.deepEqual(k, { id: blocks[1].id, s: 1, e: 1 });
}
{
  const blocks = [B('h1', 'Ab')];
  T.replaceRange(blocks, 1, 1, 'x\n\ny');
  assert.deepEqual(sh(blocks), ['h1:Ax', 'p:yb']);
  const blocks2 = [B('h1', 'Ab')];
  T.replaceRange(blocks2, 1, 1, 'x\ny');
  assert.deepEqual(sh(blocks2), ['h1:A', 'p:x\nyb'], 'un paragraphe de deux lignes ne s\'écrase pas dans un titre');
}
{
  const q = B('quote', 'ab'), blocks = [q];
  assert.deepEqual(T.replaceRange(blocks, 1, 1, 'x\ny'), { id: q.id, s: 4, e: 4 });
  assert.deepEqual(sh(blocks), ['quote:ax\nyb']);
}
{
  const blocks = [B('bullet', 'ab')];
  T.replaceRange(blocks, 1, 1, '- x\n- y');
  assert.deepEqual(sh(blocks), ['bullet:a', 'bullet:x', 'bullet:yb']);
  const blocks2 = [B('bullet', 'ab', [B('bullet', 'c')])];
  T.replaceRange(blocks2, 1, 1, '- x\n- y');
  assert.deepEqual(sh(blocks2), [['bullet:a', ['bullet:x', 'bullet:yb', 'bullet:c']]]);
  assert.equal(T.flat(blocks2), 'a\nx\nyb\nc');
  ok(blocks2);
}
{
  // Collage d'un titre dans un élément de liste imbriqué : le titre sort de la liste, rien ne se perd.
  const c = B('bullet', 'cd'), blocks = [B('bullet', 'a', [c])];
  T.replaceRange(blocks, 3, 3, '# H\n\nz');
  assert.equal(T.flat(blocks), 'a\nc\nH\nzd');
  ok(blocks);
}
{
  const c = B('code', 'ab'), blocks = [c];
  assert.deepEqual(T.replaceRange(blocks, 1, 1, 'x\n\ny'), { id: c.id, s: 5, e: 5 });
  assert.deepEqual(sh(blocks), ['code:ax\n\nyb']);
}
{
  const blocks = [B('p', 'aZ')];
  const k = T.replaceRange(blocks, 1, 1, 't\n\n```\nk\n```')!;
  assert.deepEqual(sh(blocks), ['p:at', 'code:k', 'p:Z']);
  assert.deepEqual(k, { id: blocks[2].id, s: 0, e: 0 });
}
{
  const blocks = [B('divider'), B('p', 'x')];
  const k = T.replaceRange(blocks, 0, 0, 'hi')!;
  assert.deepEqual(sh(blocks), ['divider:', 'p:hi', 'p:x']);
  assert.deepEqual(k, { id: blocks[1].id, s: 2, e: 2 });
  const blocks2 = [B('divider'), B('p', 'x')];
  assert.equal(T.replaceRange(blocks2, 0, 0, ''), null);
  assert.deepEqual(sh(blocks2), ['divider:', 'p:x']);
}
{
  // Tout sélectionner puis coller : le document devient le collage.
  const blocks = [B('h1', 'T'), B('bullet', 'a', [B('bullet', 'b')]), B('p', 'fin')];
  T.replaceRange(blocks, 0, T.flat(blocks).length, '# Nouveau\n\n- x');
  assert.deepEqual(sh(blocks), ['h1:Nouveau', 'bullet:x']);
  // Collé au début d'un élément de liste vide : la liste collée prend sa place.
  const blocks2 = [B('p', 'a'), B('bullet')];
  T.replaceRange(blocks2, 2, 2, '- x\n- y');
  assert.deepEqual(sh(blocks2), ['p:a', 'bullet:x', 'bullet:y']);
  const tg = B('toggle', '', [B('p', 'z')]), blocks3 = [tg];
  T.replaceRange(blocks3, 0, 0, '# H\n\nk');
  assert.equal(blocks3[0], tg, 'un toggle sans titre reste');
}
{
  // Le texte à plat avant/après un remplacement : la plage remplacée, et elle seule, a changé.
  const mkDoc = (): Block[] => [B('p', 'Bonjour'), B('bullet', 'un', [B('bullet', 'deux')]), B('quote', 'cité'), B('p', 'fin')];
  const f = T.flat(mkDoc());
  for (let s = 0; s <= f.length; s += 3) for (let e = s; e <= f.length; e += 4) {
    const bs = mkDoc();
    T.replaceRange(bs, s, e, 'Q');
    assert.equal(T.flat(bs), f.slice(0, s) + 'Q' + f.slice(e), `plage ${s}-${e}`);
    ok(bs);
  }
}

// ---------- Texte collé ----------
// Markdown ou texte brut ?
assert.ok(!T.isMarkdown('a\nb'));
assert.ok(!T.isMarkdown('Un long texte.\n\nDeux paragraphes, une ligne avec **gras**.'));
assert.ok(!T.isMarkdown('1. Introduction\nTexte'), 'un seul élément de liste : texte brut');
assert.ok(!T.isMarkdown('a - b\nc > d'), 'tiret et chevron au milieu de la ligne');
assert.ok(T.isMarkdown('- a\n- b'));
assert.ok(T.isMarkdown('1. a\n2. b'));
assert.ok(T.isMarkdown('# Titre\ntexte'));
assert.ok(T.isMarkdown('texte\n```\nk\n```'));
assert.ok(T.isMarkdown('> cité\nfin'));
assert.ok(T.isMarkdown('| a | b |\n| --- | --- |'));
assert.ok(T.isMarkdown('a\n---\nb'));
assert.ok(T.isMarkdown('![img](x.png)\nlégende'));
assert.ok(T.isMarkdown('<details><summary>T</summary>\nx\n</details>'));
{
  // Un gros texte brut collé dans un paragraphe : un seul bloc, sauts de ligne et lignes vides gardés.
  const big = Array.from({ length: 38 }, (_, i) => i % 5 === 4 ? '' : `Ligne ${i} du texte, assez longue pour ressembler à un vrai paragraphe.`).join('\n');
  const p = B('p', 'avant après'), blocks = [p];
  const k = T.paste(blocks, 6, 6, big)!;
  assert.equal(blocks.length, 1);
  assert.equal(p.text, 'avant ' + big + 'après');
  assert.deepEqual(k, { id: p.id, s: 6 + big.length, e: 6 + big.length });
}
{
  // Retours chariot Windows et sauts de ligne finaux retirés.
  const p = B('p'), blocks = [p];
  T.paste(blocks, 0, 0, 'a\r\nb\r\n\r\nc\r\n\r\n');
  assert.deepEqual(sh(blocks), ['p:a\nb\n\nc']);
}
{
  // Dans une citation, un encadré : tout dans le bloc.
  for (const t of ['quote', 'callout'] as const) {
    const q = B(t, 'x'), blocks = [q];
    T.paste(blocks, 1, 1, '\nun\n\ndeux');
    assert.deepEqual(sh(blocks), [`${t}:x\nun\n\ndeux`]);
  }
}
{
  // Dans un titre : la première ligne dans le titre, tout le reste en un seul paragraphe, la fin du titre derrière.
  const h = B('h2', 'AB'), y = B('p', 'y'), blocks = [h, y];
  const k = T.paste(blocks, 1, 1, 'un\ndeux\n\ntrois')!;
  assert.deepEqual(sh(blocks), ['h2:Aun', 'p:deux\n\ntroisB', 'p:y']);
  assert.deepEqual(k, { id: blocks[1].id, s: 'deux\n\ntrois'.length, e: 'deux\n\ntrois'.length });
}
{
  // Dans un élément de liste : pareil, le paragraphe vient après l'élément.
  const a = B('bullet', 'a'), b = B('bullet', 'b'), blocks = [a, b];
  T.paste(blocks, 1, 1, ' x\ny\nz');
  assert.deepEqual(sh(blocks), ['bullet:a x', 'p:y\nz', 'bullet:b']);
  ok(blocks);
}
{
  // Une seule ligne utile suivie de lignes vides : rien d'autre ne se crée.
  const h = B('h1', 'T'), blocks = [h];
  T.paste(blocks, 1, 1, '!\n\n\n');
  assert.deepEqual(sh(blocks), ['h1:T!']);
}
{
  // Dans un toggle : le paragraphe va en tête de son contenu.
  const tog = B('toggle', 'T', [B('p', 'in')]), blocks = [tog];
  T.paste(blocks, 1, 1, '1\n2');
  assert.deepEqual(sh(blocks), [['toggle:T1', ['p:2', 'p:in']]]);
}
{
  // Sur un séparateur : un paragraphe d'un seul tenant après lui.
  const d = B('divider'), blocks = [d];
  T.paste(blocks, 0, 0, 'a\n\nb');
  assert.deepEqual(sh(blocks), ['divider:', 'p:a\n\nb']);
}
{
  // Dans du code : tel quel, même du Markdown.
  const c = B('code', 'k'), blocks = [c];
  T.paste(blocks, 1, 1, '\n- a\n- b\n# t');
  assert.deepEqual(sh(blocks), ['code:k\n- a\n- b\n# t']);
}
{
  // Sélection à cheval sur plusieurs blocs remplacée par un texte brut : un seul bloc.
  const a = B('p', 'abc'), b = B('h1', 'def'), c = B('p', 'ghi'), blocks = [a, b, c];
  const f = T.flat(blocks);
  T.paste(blocks, 1, f.indexOf('g') + 1, 'X\nY\n\nZ');
  assert.deepEqual(sh(blocks), ['p:aX\nY\n\nZhi']);
}
{
  // Tout sélectionné puis collé : le texte remplace la note, en un bloc.
  const blocks = [B('h1', 'T'), B('p', 'x'), B('bullet', 'y')];
  T.paste(blocks, 0, T.flat(blocks).length, 'nouveau\ntexte');
  assert.deepEqual(sh(blocks), ['p:nouveau\ntexte']);
}
{
  // Titre sélectionné en entier : il devient le paragraphe collé ; sélectionné en partie, il reste titre.
  const blocks = [B('h1', 'T')];
  T.paste(blocks, 0, 1, 'a\nb');
  assert.deepEqual(sh(blocks), ['p:a\nb']);
  const b2 = [B('h1', 'Tx')];
  T.paste(b2, 0, 1, 'a\nb');
  assert.deepEqual(sh(b2), ['h1:a', 'p:bx']);
}
{
  // Du Markdown devient des blocs, sans découper les paragraphes ligne par ligne.
  const blocks = [B('p')];
  T.paste(blocks, 0, 0, 'Titre\nligne\n- a\n- b\n```\nk\nl\n```');
  assert.deepEqual(sh(blocks), ['p:Titre\nligne', 'bullet:a', 'bullet:b', 'code:k\nl']);
}
{
  const blocks = [B('p')];
  T.paste(blocks, 0, 0, '# Plan\n\nIntro sur\ndeux lignes.\n\n- un\n- deux\n  - sous');
  assert.deepEqual(sh(blocks), ['h1:Plan', 'p:Intro sur\ndeux lignes.', 'bullet:un', ['bullet:deux', ['bullet:sous']]]);
  ok(blocks);
}
{
  // Une ligne : insertion simple, comme avant.
  const p = B('p', 'ab'), blocks = [p];
  assert.deepEqual(T.paste(blocks, 1, 1, 'X'), { id: p.id, s: 2, e: 2 });
  assert.equal(p.text, 'aXb');
  assert.equal(T.paste([], 0, 0, 'a\nb'), null);
}

// ---------- Identifiants gardés quand le document change de l'extérieur ----------
{
  const prev = [B('h1', 'T'), B('p', 'a'), B('p', 'b')];
  const next = [B('h1', 'T'), B('p', 'a2'), B('p', 'b'), B('p', 'c')];
  const fresh = next[3].id;
  T.keepIds(prev, next);
  assert.deepEqual(next.slice(0, 3).map(b => b.id), prev.map(b => b.id));
  assert.equal(next[3].id, fresh);
}
{
  const prev = [B('p', 'a'), B('bullet', 'b')];
  const next = [B('h1', 'X'), B('p', 'a'), B('bullet', 'b')];
  const fresh = next[0].id;
  T.keepIds(prev, next);
  assert.deepEqual([next[1].id, next[2].id], [prev[0].id, prev[1].id]);
  assert.equal(next[0].id, fresh);
  assert.equal(new Set(next.map(b => b.id)).size, 3);
}
{
  const t = B('toggle', 'T', [B('p', 'x')]);
  const prev = [t], next = [B('toggle', 'T', [B('p', 'x coché')])];
  T.keepIds(prev, next);
  assert.equal(next[0].id, t.id);
  assert.equal(next[0].children![0].id, t.children![0].id);
  const ids = (bs: Block[]): string[] => T.walk(bs).map(r => r.b.id);
  const p2 = [B('p', 'a'), B('p', 'b')], n2 = [B('p', 'a')];
  T.keepIds(p2, n2);
  assert.equal(new Set(ids(n2)).size, 1);
}

// ---------- Images collées ou déposées ----------
{
  const img = (): Block => B('image', '', undefined, { src: 'data:image/png;base64,AAAA' });
  // Paragraphe vide : remplacé ; un paragraphe vide est créé dessous pour continuer.
  let p = B('p'), bs = [B('p', 'avant'), p];
  let c = T.insertImages(bs, p, 0, [img()]);
  assert.deepEqual(sh(bs), ['p:avant', 'image:', 'p:']); assert.equal(c?.id, bs[2].id);
  // Curseur au milieu : le texte est coupé, l'image entre les deux moitiés.
  p = B('p', 'abcdef'); bs = [p];
  c = T.insertImages(bs, p, 3, [img(), img()]);
  assert.deepEqual(sh(bs), ['p:abc', 'image:', 'image:', 'p:def']); assert.deepEqual(c, { id: bs[3].id, s: 0, e: 0 });
  // Au début : avant le bloc, curseur gardé dedans ; à la fin : après, avec un paragraphe neuf.
  p = B('h2', 'Titre'); bs = [p];
  c = T.insertImages(bs, p, 0, [img()]);
  assert.deepEqual(sh(bs), ['image:', 'h2:Titre']); assert.equal(c?.id, p.id);
  p = B('p', 'fin'); bs = [p, B('p')];
  c = T.insertImages(bs, p, 3, [img()]);
  assert.deepEqual(sh(bs), ['p:fin', 'image:', 'p:']); assert.equal(c?.id, bs[2].id, 'paragraphe vide suivant réutilisé');
  // Liste imbriquée : l'image sort au niveau où elle peut vivre, la liste reste intacte avant elle.
  const kid = B('bullet', 'b'), top = B('bullet', 'a', [kid]); bs = [top];
  T.insertImages(bs, kid, 1, [img()]); T.normalize(bs); ok(bs);
  assert.deepEqual(sh(bs), [['bullet:a', ['bullet:b']], 'image:', 'p:']);
  // Sans bloc : à la fin du document ; sans image : rien.
  bs = [B('p', 'x')]; T.insertImages(bs, null, 0, [img()]);
  assert.deepEqual(sh(bs), ['p:x', 'image:', 'p:']);
  assert.equal(T.insertImages(bs, null, 0, []), null);
  // Bloc de code : jamais coupé.
  p = B('code', 'a\nb'); bs = [p]; T.insertImages(bs, p, 1, [img()]);
  assert.deepEqual(sh(bs), ['code:a\nb', 'image:', 'p:']);
}

console.log('notes-tree : ok');
