// Checks and finishes a release. See packaging/release.md.
//
//   node scripts/release.mjs version [tag]   every app has one version, and the tag names it
//   node scripts/release.mjs pack <folder>   the folder holds a whole release: adds latest.json and SHA256SUMS
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const json = (path) => JSON.parse(read(path));
const fail = (message) => {
  console.error(process.env.GITHUB_ACTIONS ? `::error::${message}` : message);
  process.exit(1);
};

function version(tag) {
  const versions = {
    'Cargo.toml': /^version = "(.+)"/m.exec(read('Cargo.toml'))?.[1],
    'desktop/src-tauri/tauri.conf.json': json('desktop/src-tauri/tauri.conf.json').version,
    'extension/manifest.json': json('extension/manifest.json').version,
    'android/app/build.gradle.kts': /versionName = "(.+)"/.exec(read('android/app/build.gradle.kts'))?.[1],
    'android/wear/build.gradle.kts': /versionName = "(.+)"/.exec(read('android/wear/build.gradle.kts'))?.[1],
  };
  const found = new Set(Object.values(versions));
  if (found.size !== 1 || found.has(undefined)) fail(`The versions differ: ${JSON.stringify(versions)}`);
  const [only] = found;
  if (tag && tag !== `v${only}`) fail(`The tag ${tag} does not match the apps' version ${only}.`);
  return only;
}

/** Whether the app's updater would take `file` with this signature (minisign, as base64). */
function signed(folder, file, signature) {
  const line = (text) => Buffer.from(Buffer.from(text, 'base64').toString().split('\n')[1], 'base64');
  const key = line(json('desktop/src-tauri/tauri.conf.json').plugins.updater.pubkey);
  const sig = line(signature);
  const spki = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), key.subarray(10)]);
  const data = readFileSync(join(folder, file));
  // "ED" signs the file's BLAKE2b hash, "Ed" the file itself.
  const message = sig.subarray(0, 2).toString() === 'ED' ? createHash('blake2b512').update(data).digest() : data;
  return (
    sig.subarray(2, 10).equals(key.subarray(2, 10)) &&
    verify(null, message, createPublicKey({ key: spki, format: 'der', type: 'spki' }), sig.subarray(10, 74))
  );
}

function pack(folder) {
  const v = version();
  const appImage = `WM.Pass_${v}_amd64.AppImage`;
  const msi = `WM.Pass_${v}_x64_en-US.msi`;
  const mac = 'WM.Pass_universal.app.tar.gz';
  // What the updater asks for, and the file it gets.
  const platforms = {
    'linux-x86_64': appImage,
    'linux-x86_64-appimage': appImage,
    'linux-x86_64-deb': `WM.Pass_${v}_amd64.deb`,
    'linux-x86_64-rpm': `WM.Pass-${v}-1.x86_64.rpm`,
    'windows-x86_64': msi,
    'windows-x86_64-msi': msi,
    'windows-x86_64-nsis': `WM.Pass_${v}_x64-setup.exe`,
    'darwin-aarch64': mac,
    'darwin-x86_64': mac,
    'darwin-aarch64-app': mac,
    'darwin-x86_64-app': mac,
  };
  const updates = [...new Set(Object.values(platforms))];
  const wanted = [
    ...updates,
    ...updates.map((file) => `${file}.sig`),
    `WM.Pass_${v}_universal.dmg`,
    `wm-pass-${v}-android.apk`,
    `wm-pass-${v}-wear.apk`,
    'wm-pass-chrome.zip',
    'wm-pass-firefox.zip',
    `wmpass-${v}-aarch64-apple-darwin.tar.gz`,
    `wmpass-${v}-x86_64-apple-darwin.tar.gz`,
    `wmpass-${v}-aarch64-unknown-linux-gnu.tar.gz`,
    `wmpass-${v}-x86_64-unknown-linux-gnu.tar.gz`,
    `wmpass-${v}-x86_64-pc-windows-msvc.zip`,
  ];
  // Only there when Mozilla signed the Firefox build.
  const optional = ['wm-pass-firefox.xpi'];
  const written = ['latest.json', 'SHA256SUMS'];

  const files = readdirSync(folder).filter((file) => !written.includes(file));
  const missing = wanted.filter((file) => !files.includes(file));
  const extra = files.filter((file) => !wanted.includes(file) && !optional.includes(file));
  if (missing.length) fail(`Missing from the release: ${missing.join(', ')}`);
  if (extra.length) fail(`Not expected in the release: ${extra.join(', ')}`);

  const signatures = {};
  for (const file of updates) {
    signatures[file] = readFileSync(join(folder, `${file}.sig`), 'utf8').trim();
    if (!signed(folder, file, signatures[file])) fail(`The app's updater would refuse ${file}: its signature is wrong.`);
  }

  const url = (file) => `https://github.com/wasi-master/wm-pass/releases/download/v${v}/${file}`;
  const manifest = {
    version: v,
    notes: '',
    pub_date: new Date().toISOString(),
    platforms: Object.fromEntries(
      Object.entries(platforms).map(([name, file]) => [name, { signature: signatures[file], url: url(file) }]),
    ),
  };
  writeFileSync(join(folder, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  const sums = [...files, 'latest.json']
    .sort()
    .map((file) => `${createHash('sha256').update(readFileSync(join(folder, file))).digest('hex')}  ${file}\n`);
  writeFileSync(join(folder, 'SHA256SUMS'), sums.join(''));
  console.log(`${sums.length + 1} files, ${updates.length} update signatures checked`);
}

const [command, argument] = process.argv.slice(2);
if (command === 'version') console.log(version(argument));
else if (command === 'pack' && argument) pack(argument);
else fail('Usage: release.mjs version [tag] | release.mjs pack <folder>');
