// Classement du portier sans IA : node scripts/porter.test.ts
import assert from 'node:assert/strict';
import { fallback, frame, mention, unwrap } from '../src/features/projects/porter.ts';

const team = ['designer', 'testeur', 'plume'];
assert.equal(mention('@Plume reprends le titre', team), 'plume');
assert.equal(mention('écris à a@plume.fr', team), '');
assert.equal(mention('@inconnu fais ça', team), '');
assert.deepEqual(fallback('@designer élargis la grille', team).kind, 'consigne');
assert.equal(fallback('@designer élargis la grille', team).to, 'designer');
assert.deepEqual(fallback('change de cap : plutôt du vert', team), { kind: 'cap', to: 'principal', summary: 'change de cap : plutôt du vert' });
assert.equal(fallback('x'.repeat(200), team).summary.length, 90);
// Messages forcés : l'en-tête du portier et le préambule du Mac disparaissent à l'affichage.
const framed = frame('Plutôt en vert', { kind: 'cap', to: 'principal', summary: 'passer au vert' }, 'f-abc1');
assert.match(framed, /^<portier id="f-abc1">\n.*passer au vert/);
assert.ok(framed.endsWith('Plutôt en vert\n</portier-message>'));
// Tel que le journal le rend (contexte de hook précédé d'un libellé de Claude Code) : le Mac coupe au bloc, la page le déballe.
assert.deepEqual(unwrap(framed.slice(framed.indexOf('<portier'))), { text: 'Plutôt en vert', forced: true });
// Anciens messages forcés (en-tête sans id, sans fin de bloc) : toujours déballés.
assert.deepEqual(unwrap('<portier>\nx\n</portier>\n\nAncien'), { text: 'Ancien', forced: true });
assert.deepEqual(unwrap(framed), { text: 'Plutôt en vert', forced: true });
const cut = "L'utilisateur a interrompu ton tour en cours pour intervenir. Ce que tu avais commencé reste en l'état : lis son message.\n\n" + framed;
assert.deepEqual(unwrap(cut), { text: 'Plutôt en vert', forced: true });
assert.deepEqual(unwrap('Bonjour\n\nça va'), { text: 'Bonjour\n\nça va', forced: false });
assert.match(frame('@testeur relance', { kind: 'consigne', to: 'testeur', summary: 'x' }), /sous-agent « testeur »/);
console.log('porter : ok');
