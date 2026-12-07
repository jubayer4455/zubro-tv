/**
 * Cross-platform Hub executable builder (works on Ubuntu GitHub Actions & Windows):
 * 1. Runs @yao-pkg/pkg (Node 22 SEA) to build Windows, Linux, and macOS executables
 * 2. Patches the resulting Windows PE executable(s) in apps/hub/release/*.exe:
 *    - Replaces the default green Node.js icon with ZUBRO TV's multi-size .ico (256..16px)
 *    - Updates Windows FileDescription / ProductName / CompanyName metadata to "ZUBRO TV"
 *    - Switches PE OptionalHeader Subsystem from 3 (WINDOWS_CUI console) to 2 (WINDOWS_GUI)
 *      so double-clicking ZubroTV-Windows.exe opens ZERO black terminal window!
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ResEdit from 'resedit';

const hubDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const rootDir = join(hubDir, '../..');
const releaseDir = join(hubDir, 'release');
const icoPath = join(hubDir, 'assets/zubrotv.ico');

function patchWindowsExe(exePath) {
  const rawPe = readFileSync(exePath);
  const exe = ResEdit.NtExecutable.from(rawPe, { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);

  const iconFile = ResEdit.Data.IconFile.from(readFileSync(icoPath));
  const existingGroups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const groupId = existingGroups[0]?.id ?? 1;
  const lang = existingGroups[0]?.lang ?? 1033;

  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    groupId,
    lang,
    iconFile.icons.map((item) => item.data),
  );

  const viList = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const vi = viList[0] ?? ResEdit.Resource.VersionInfo.createEmpty();
  vi.setFileVersion(1, 0, 7, 0, lang);
  vi.setProductVersion(1, 0, 7, 0, lang);
  vi.setStringValues(
    { lang, codepage: 1200 },
    {
      CompanyName: 'ZUBRO TV',
      FileDescription: 'ZUBRO TV',
      FileVersion: '1.0.7',
      InternalName: 'ZubroTV',
      LegalCopyright: 'ZUBRO TV (AGPL-3.0)',
      OriginalFilename: 'ZubroTV-Windows.exe',
      ProductName: 'ZUBRO TV',
      ProductVersion: '1.0.7',
    },
  );
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);

  const out = Buffer.from(exe.generate());
  const peOffset = out.readUInt32LE(0x3c);
  if (out.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0') {
    throw new Error(`Invalid PE signature in ${exePath}`);
  }
  const subsystemOffset = peOffset + 24 + 68;
  const oldSub = out.readUInt16LE(subsystemOffset);
  out.writeUInt16LE(2, subsystemOffset); // 2 = IMAGE_SUBSYSTEM_WINDOWS_GUI (zero console window!)

  // Clear Authenticode certificate directory entry since PE resources were updated
  const magic = out.readUInt16LE(peOffset + 24);
  const certDirOffset = peOffset + 24 + (magic === 0x20b ? 112 : 96) + 4 * 8;
  out.writeUInt32LE(0, certDirOffset);
  out.writeUInt32LE(0, certDirOffset + 4);

  writeFileSync(exePath, out);
  console.log(`✓ Patched ${exePath} (Subsystem ${oldSub} -> 2 WINDOWS_GUI + ZUBRO TV .ico + VersionInfo)`);
}

async function main() {
  if (!existsSync(icoPath)) {
    throw new Error(`Missing icon file: ${icoPath}`);
  }

  const targets = process.env.ZUBRO_EXE_TARGETS || 'node22-win-x64,node22-linux-x64,node22-macos-x64';
  if (!process.env.SKIP_PKG_STEP) {
    console.log(`1/2 Packaging executables for targets: ${targets}...`);
    const pkgBin = join(rootDir, 'node_modules/@yao-pkg/pkg/lib-es5/bin.js');
    execFileSync(
      process.execPath,
      [pkgBin, '.', '--targets', targets, '--no-bytecode', '--public-packages', '*', '--public', '--out-path', 'release'],
      { cwd: hubDir, stdio: 'inherit' },
    );
  }

  console.log('2/2 Branding & converting Windows .exe to silent GUI mode...');
  const exes = readdirSync(releaseDir).filter((f) => f.toLowerCase().endsWith('.exe'));
  if (!exes.length) throw new Error('No .exe found in apps/hub/release');
  for (const f of exes) {
    patchWindowsExe(join(releaseDir, f));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
