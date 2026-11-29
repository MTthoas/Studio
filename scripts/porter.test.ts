// Classement du portier sans IA : node scripts/porter.test.ts
import assert from 'node:assert/strict';
import { fallback, mention } from '../src/features/projects/porter.ts';

const team = ['designer', 'testeur', 'plume'];
assert.equal(mention('@Plume reprends le titre', team), 'plume');
assert.equal(mention('écris à a@plume.fr', team), '');
assert.equal(mention('@inconnu fais ça', team), '');
assert.deepEqual(fallback('@designer élargis la grille', team).kind, 'consigne');
assert.equal(fallback('@designer élargis la grille', team).to, 'designer');
assert.deepEqual(fallback('change de cap : plutôt du vert', team), { kind: 'cap', to: 'principal', summary: 'change de cap : plutôt du vert' });
assert.equal(fallback('x'.repeat(200), team).summary.length, 90);
console.log('porter : ok');
