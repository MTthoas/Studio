// Source SideStore / AltStore de l'app iPhone (format « source v2 »), écrite sur la sortie standard :
//   node scripts/sidestore-source.ts 1.0.451 Studio-iOS.ipa > apps.json
// Jointe à chaque Release par .github/workflows/build.yml : l'iPhone ajoute une fois
// https://github.com/<dépôt>/releases/latest/download/apps.json et SideStore propose chaque nouvelle version.
// La version doit être celle écrite dans l'IPA (MARKETING_VERSION), sinon SideStore refuse l'installation ;
// les autorisations (NS…UsageDescription) sont relues dans native/project.yml pour rester identiques à l'app.
import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const [version, ipa] = process.argv.slice(2);
if (!version || !ipa) { console.error('usage : node scripts/sidestore-source.ts <version> <Studio-iOS.ipa>'); process.exit(1); }

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '..');
const REPO = process.env.GITHUB_REPOSITORY || 'MTthoas/Studio';
const spec = readFileSync(resolve(ROOT, 'native/project.yml'), 'utf8');
const pick = (re: RegExp, fallback: string): string => spec.match(re)?.[1]?.trim().replace(/^["']|["']$/g, '') ?? fallback;

const bundleIdentifier = pick(/PRODUCT_BUNDLE_IDENTIFIER:\s*(\S+)/, 'app.carnet.notes');
const minOSVersion = pick(/iOS:\s*"?([\d.]+)"?/, '16.0');
const privacy: Record<string, string> = {};
for (const m of spec.matchAll(/^\s*(NS\w+UsageDescription):\s*(.+)$/gm)) privacy[m[1]] = m[2].trim();

const size = statSync(ipa).size;
const date = new Date().toISOString().slice(0, 10);
const downloadURL = `https://github.com/${REPO}/releases/download/v${version}/Studio-iOS.ipa`;
const iconURL = `https://raw.githubusercontent.com/${REPO}/main/icons/icon-512.png`;
const notes = `Studio v${version} : https://github.com/${REPO}/releases/tag/v${version}`;
const description = 'Notes, projets et agents de Studio sur iPhone. Pilote les agents de ton Mac ou de ton VPS par le pont chiffré.';

const source = {
  name: 'Studio',
  identifier: `io.github.${REPO.split('/')[0].toLowerCase()}.studio`,
  subtitle: 'L’app iPhone de Studio',
  description,
  iconURL,
  website: `https://github.com/${REPO}`,
  apps: [{
    name: 'Studio',
    bundleIdentifier,
    developerName: REPO.split('/')[0],
    subtitle: 'Notes, projets et agents',
    localizedDescription: description,
    iconURL,
    tintColor: '#5B5BD6',
    category: 'productivity',
    versions: [{ version, date, localizedDescription: notes, downloadURL, size, minOSVersion }],
    // Champs « source v1 », encore lus par les versions plus anciennes de SideStore.
    version, versionDate: date, versionDescription: notes, downloadURL, size,
    appPermissions: { entitlements: [], privacy },
  }],
  news: [],
};

process.stdout.write(JSON.stringify(source, null, 2) + '\n');
