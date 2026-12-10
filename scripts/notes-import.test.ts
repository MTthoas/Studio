// Import de notes d'autres outils, parties sans DOM (features/notes/import.ts) : node scripts/notes-import.test.ts
// HTML, Evernote, OPML et .docx passent par le DOMParser du navigateur : vérifiés dans l'app.
import assert from 'node:assert/strict';
import { zip } from '../src/lib/zip.ts';
import * as I from '../src/features/notes/import.ts';

const te = new TextEncoder(), u8 = (s: string): Uint8Array => te.encode(s);
const src = (path: string, s: string | Uint8Array, top = false): I.Source => ({ path, bytes: typeof s === 'string' ? u8(s) : s, top });
const fakeImage: I.ImageFn = async (_b, name) => `data:image/png;base64,${name}`;
const byTitle = (r: I.Result, t: string): I.Imported => { const n = r.notes.find(x => x.title === t); assert.ok(n, `note « ${t} » absente : ${r.notes.map(x => x.title).join(', ')}`); return n; };

// ---------- Dates, titres, tags ----------
{
  assert.equal(I.when('20201231T235959Z'), Date.UTC(2020, 11, 31, 23, 59, 59));
  assert.equal(I.when(1_600_000_000), 1_600_000_000_000);
  assert.equal(I.when(1_600_000_000_000_000), 1_600_000_000_000); // µs (Google Keep)
  assert.equal(I.when('2021-03-04T05:06:07Z'), Date.UTC(2021, 2, 4, 5, 6, 7));
  assert.equal(I.when(''), undefined);
  assert.equal(I.cleanTitle('Projet 0123456789abcdef0123456789abcdef'), 'Projet');
  assert.equal(I.cleanTitle('2024_01_15'), '2024-01-15');
  assert.equal(I.tagOf('#Mon tag!'), 'Mon-tag');
  assert.equal(I.withTags('texte #deja', ['deja', 'nouveau', '']), 'texte #deja\n\n#nouveau');
  assert.equal(I.withTags('', ['a']), '#a');
}

// ---------- Markdown ----------
{
  const n = I.parseMarkdown('x.md', '---\ntitle: "Titre \\"cité\\""\ncreated: 2020-01-02T00:00:00Z\ntags:\n  - un\n  - deux\n---\n\nCorps\n');
  assert.equal(n.title, 'Titre "cité"');
  assert.equal(n.body, 'Corps');
  assert.equal(n.created, Date.UTC(2020, 0, 2));
  assert.deepEqual(n.tags, ['un', 'deux']);
  const h = I.parseMarkdown('Fichier.md', '# Grand titre\n\nTexte');
  assert.equal(h.title, 'Grand titre'); assert.equal(h.body, 'Texte');
  const lq = I.parseMarkdown('2024_01_15.md', 'tags:: [[a]], b\n- bloc\n  id:: 64a1-22\n- autre');
  assert.equal(lq.title, '2024-01-15'); assert.equal(lq.body, '- bloc\n- autre'); assert.deepEqual(lq.tags, ['a', 'b']);
}

// ---------- JSON ----------
{
  const keep = I.parseJson('n.json', JSON.stringify({ title: 'Courses', listContent: [{ text: 'pain', isChecked: true }, { text: 'lait', isChecked: false }], isPinned: true, labels: [{ name: 'maison' }], createdTimestampUsec: 1_600_000_000_000_000 }));
  assert.equal(keep?.notes[0]?.body, '- [x] pain\n- [ ] lait');
  assert.equal(keep?.notes[0]?.pinned, true); assert.deepEqual(keep?.notes[0]?.tags, ['maison']);
  assert.deepEqual(I.parseJson('t.json', JSON.stringify({ textContent: 'x', isTrashed: true }))?.notes, []);
  const sn = I.parseJson('s.json', JSON.stringify({ activeNotes: [{ content: 'Titre\n\nCorps', tags: ['t'], systemTags: ['pinned'], creationDate: '2020-01-01T00:00:00Z' }] }));
  assert.deepEqual([sn?.notes[0]?.title, sn?.notes[0]?.body, sn?.notes[0]?.pinned], ['Titre', 'Corps', true]);
  const roam = I.parseJson('r.json', JSON.stringify([{ title: 'Page', children: [{ string: '{{[[TODO]]}} faire', children: [{ string: 'sous' }] }] }]));
  assert.equal(roam?.notes[0]?.body, '- [ ] faire\n  - sous');
  const stn = I.parseJson('sn.json', JSON.stringify({ items: [{ uuid: 'n1', content_type: 'Note', content: { title: 'SN', text: 'corps' } }, { uuid: 't1', content_type: 'Tag', content: { title: 'étiquette', references: [{ uuid: 'n1' }] } }] }));
  assert.deepEqual([stn?.notes[0]?.title, stn?.notes[0]?.tags], ['SN', ['étiquette']]);
  assert.equal(I.parseJson('b.json', JSON.stringify({ app: 'carnet', notes: [] }))?.studio, true);
  assert.equal(I.parseJson('autre.json', '{"a":1}'), null);
  assert.equal(I.parseJson('casse.json', '{'), null);
}

// ---------- CSV, Joplin ----------
{
  assert.deepEqual(I.parseCsv('a,b\n"x, y","il dit ""oui"""\n\n'), [['a', 'b'], ['x, y', 'il dit "oui"']]);
  assert.deepEqual(I.parseCsv('a;b\n1;2'), [['a', 'b'], ['1', '2']]);
  const j = I.joplinItem('Titre\n\nCorps\n\nid: abc\ncreated_time: 2020-01-01T00:00:00.000Z\ntype_: 1');
  assert.equal(j.content, 'Titre\n\nCorps'); assert.equal(j.meta.type_, '1');
}

// ---------- Export en archive : Obsidian, Notion, liens et images relatifs ----------
{
  const z = new Uint8Array(await zip([
    { name: 'Coffre/Accueil.md', text: '---\ntags: [projet]\n---\nVoir [la suite](Sous%20dossier/Suite.md), [[Suite#Partie|alias]], ![[schema.png]] et ![[Suite]].\n\n```\n![[pas touche.png]]\n```' },
    { name: 'Coffre/Sous dossier/Suite.md', text: '# Suite\n\n![photo](../img/photo.png) ![absente](rien.png)' },
    { name: 'Coffre/schema.png', text: 'PNG' },
    { name: 'Coffre/img/photo.png', text: 'PNG2' },
    { name: 'Coffre/.obsidian/app.json', text: '{}' },
    { name: 'Coffre/base_all.csv', text: 'a\n1' },
    { name: 'Coffre/base.csv', text: 'Nom,Statut\nA,fait' },
    { name: 'Coffre/sauvegarde.json', text: JSON.stringify({ app: 'carnet', notes: [] }) },
  ]).arrayBuffer());
  const all = await I.expand([src('export.zip', z, true)]);
  const r = await I.convert(all, fakeImage);
  assert.deepEqual(r.notes.map(n => n.title).sort(), ['Accueil', 'Suite', 'base']);
  assert.equal(r.studio.length, 1);
  const a = byTitle(r, 'Accueil');
  assert.match(a.body, /Voir \[\[Suite\|la suite\]\], \[\[Suite\|alias\]\], !\[\]\(data:image\/png;base64,schema\.png\) et \[\[Suite\]\]\./);
  assert.match(a.body, /```\n!\[\[pas touche\.png\]\]\n```/);
  assert.match(a.body, /#projet$/);
  assert.equal(byTitle(r, 'Suite').body, '![photo](data:image/png;base64,photo.png) absente');
  assert.equal(byTitle(r, 'base').body.split('\n')[0], '| Nom | Statut |');
  assert.deepEqual(r.skipped, []);
}

// ---------- Fichier inconnu choisi seul ----------
{
  const r = await I.convert([src('photo.psd', 'x', true), src('note.txt', 'Bonjour', true)], fakeImage);
  assert.deepEqual(r.skipped, ['photo.psd']);
  assert.deepEqual(r.notes.map(n => [n.title, n.body]), [['note', 'Bonjour']]);
}

console.log('notes-import : ok');
