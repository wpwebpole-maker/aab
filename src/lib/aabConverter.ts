import JSZip from 'jszip';
import {
  BinaryVerificationReport,
  compileAndroidManifestProto,
  compileBundleConfigPb,
  compileResourcesPb,
  compileWebViewDex,
  generateDefaultLauncherIconPng,
  signSfWithPkcs7Rsa,
  verifyCompiledArtifacts,
} from './androidBinaryCompiler';

export type ProjectType =
  | 'android-studio'
  | 'web-pwa'
  | 'cordova-capacitor'
  | 'apk-archive'
  | 'general-app';

export type EntryCategory = 'manifest' | 'dex' | 'res' | 'assets' | 'lib' | 'root';

export interface ZipEntryInfo {
  originalPath: string;
  normalizedPath: string;
  mappedPath: string;
  category: EntryCategory;
  size: number;
}

export interface BundleConfigOptions {
  appName: string;
  packageName: string;
  versionName: string;
  versionCode: number;
  minSdkVersion: number;
  targetSdkVersion: number;
  splitAbi: boolean;
  splitDensity: boolean;
  splitLanguage: boolean;
  compression: 'balanced' | 'maximum' | 'store';
  includeSigningMetadata: boolean;
  keyAlias: string;
  organization: string;
}

export interface InspectedZip {
  fileName: string;
  fileSize: number;
  projectType: ProjectType;
  projectTypeLabel: string;
  entries: ZipEntryInfo[];
  suggestedConfig: BundleConfigOptions;
  hasExistingManifest: boolean;
  hasDexFiles: boolean;
  detectedEntryHtml: string | null;
  detectedIconEntryPath: string | null;
  fileCount: number;
  totalUncompressedSize: number;
  skippedJunkCount: number;
}

export interface ConversionProgress {
  stage: number;
  totalStages: number;
  label: string;
  detail: string;
  percent: number;
}

export interface OutputEntryInfo {
  path: string;
  size: number;
  category: string;
}

export interface ConvertedBundleResult {
  outputFileName: string;
  blob: Blob;
  downloadUrl: string;
  outputSize: number;
  sourceSize: number;
  sha256: string;
  certFingerprintSha256: string | null;
  totalFiles: number;
  generatedManifestXml: string;
  manifestMfContent: string;
  outputEntries: OutputEntryInfo[];
  config: BundleConfigOptions;
  verification: BinaryVerificationReport;
  dexSource: 'compiled-webview' | 'source-zip';
  activityClassName: string;
  entryAssetUrl: string;
  createdAt: string;
  durationMs: number;
}

export interface ConversionHistoryItem {
  id: string;
  sourceFileName: string;
  outputFileName: string;
  appName: string;
  packageName: string;
  versionName: string;
  versionCode: number;
  sourceSize: number;
  outputSize: number;
  totalFiles: number;
  sha256: string;
  createdAt: string;
}

const HISTORY_STORAGE_KEY = 'wpwebpole_aab_history_v1';

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  const value = bytes / Math.pow(k, i);
  return `${value >= 100 || i === 0 ? Math.round(value) : value.toFixed(1)} ${sizes[i]}`;
}

export function isValidPackageName(pkg: string): boolean {
  return /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(pkg.trim());
}

export function sanitizeSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'app-bundle'
  );
}

function deriveAppNameFromFilename(fileName: string): string {
  const base = fileName.replace(/\.zip$/i, '').replace(/[-_]+/g, ' ').trim();
  if (!base) return 'WPWebpole App';
  return base
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function derivePackageFromName(appName: string): string {
  const clean = appName
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/^[0-9]+/, '');
  const segment = clean.length >= 2 ? clean.slice(0, 24) : 'myapp';
  return `com.wpwebpole.${segment}`;
}

// --- Web Crypto SHA-256 helpers ---

async function sha256Base64(data: Uint8Array): Promise<string> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const hashBuffer = await crypto.subtle.digest('SHA-256', copy.buffer);
  const bytes = new Uint8Array(hashBuffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(hashBuffer);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// --- Mapping & Project Detection ---

function isJunkEntry(path: string): boolean {
  const lower = path.toLowerCase();
  return (
    lower.startsWith('__macosx/') ||
    lower.includes('/__macosx/') ||
    lower.endsWith('/.ds_store') ||
    lower === '.ds_store' ||
    lower.endsWith('/thumbs.db') ||
    lower === 'thumbs.db' ||
    lower.includes('/.git/') ||
    lower.startsWith('.git/')
  );
}

function stripSingleRootFolder(paths: string[]): string {
  if (paths.length === 0) return '';
  const firstSlash = paths[0].indexOf('/');
  if (firstSlash === -1) return '';
  const candidate = paths[0].slice(0, firstSlash + 1);
  const allMatch = paths.every((p) => p.startsWith(candidate));
  return allMatch ? candidate : '';
}

function classifyAndMapEntry(
  normalizedPath: string,
  projectType: ProjectType
): { mappedPath: string; category: EntryCategory } {
  const lower = normalizedPath.toLowerCase();

  if (
    lower === 'androidmanifest.xml' ||
    lower.endsWith('/src/main/androidmanifest.xml') ||
    lower === 'base/manifest/androidmanifest.xml'
  ) {
    return { mappedPath: 'base/manifest/AndroidManifest.xml', category: 'manifest' };
  }

  if (lower.endsWith('.dex')) {
    const fileName = normalizedPath.split('/').pop() || 'classes.dex';
    return { mappedPath: `base/dex/${fileName}`, category: 'dex' };
  }

  if (lower.endsWith('.so')) {
    const libMatch = normalizedPath.match(/(?:^|\/)lib\/([^/]+\/[^/]+\.so)$/i);
    if (libMatch) {
      return { mappedPath: `base/lib/${libMatch[1]}`, category: 'lib' };
    }
    const fileName = normalizedPath.split('/').pop() || 'libapp.so';
    return { mappedPath: `base/lib/arm64-v8a/${fileName}`, category: 'lib' };
  }

  const resMatch = normalizedPath.match(/(?:^|\/)(?:src\/main\/)?res\/(.+)$/i);
  if (resMatch) {
    // In Android App Bundles, values/*.xml are compiled into base/resources.pb;
    // keep raw source values XML under base/root/ so base/res/ only holds file resources.
    if (/^values(?:-[^/]+)?\/.+\.xml$/i.test(resMatch[1])) {
      return { mappedPath: `base/root/res/${resMatch[1]}`, category: 'root' };
    }
    return { mappedPath: `base/res/${resMatch[1]}`, category: 'res' };
  }

  // For Web / HTML5 / PWA apps, keep assets/ (e.g. Vite/React assets/*.js, assets/*.css)
  // alongside index.html inside base/assets/www/ so relative URLs resolve in WebView.
  if (projectType === 'web-pwa') {
    const wwwMatch = normalizedPath.match(/(?:^|\/)(?:www|dist|build|public)\/(.+)$/i);
    if (wwwMatch) {
      return { mappedPath: `base/assets/www/${wwwMatch[1]}`, category: 'assets' };
    }
    return { mappedPath: `base/assets/www/${normalizedPath}`, category: 'assets' };
  }

  const assetsMatch = normalizedPath.match(/(?:^|\/)(?:src\/main\/)?assets\/(.+)$/i);
  if (assetsMatch) {
    return { mappedPath: `base/assets/${assetsMatch[1]}`, category: 'assets' };
  }

  const wwwMatch = normalizedPath.match(/(?:^|\/)(?:www|dist|build|public)\/(.+)$/i);
  if (wwwMatch) {
    return { mappedPath: `base/assets/www/${wwwMatch[1]}`, category: 'assets' };
  }

  if (projectType === 'cordova-capacitor') {
    return { mappedPath: `base/assets/www/${normalizedPath}`, category: 'assets' };
  }

  if (
    lower.endsWith('.html') ||
    lower.endsWith('.htm') ||
    lower.endsWith('.js') ||
    lower.endsWith('.mjs') ||
    lower.endsWith('.css') ||
    lower.endsWith('.svg') ||
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.webp') ||
    lower.endsWith('.woff2') ||
    lower.endsWith('.ttf') ||
    lower.endsWith('.json')
  ) {
    return { mappedPath: `base/assets/www/${normalizedPath}`, category: 'assets' };
  }

  return { mappedPath: `base/root/${normalizedPath}`, category: 'root' };
}

function getProjectTypeLabel(type: ProjectType): string {
  switch (type) {
    case 'android-studio':
      return 'Android Studio Project';
    case 'cordova-capacitor':
      return 'Cordova / Capacitor Hybrid App';
    case 'web-pwa':
      return 'Web / HTML5 Application';
    case 'apk-archive':
      return 'Compiled Android Archive';
    default:
      return 'Application Archive';
  }
}

export async function inspectZipArchive(file: File): Promise<InspectedZip> {
  const headerSlice = await file.slice(0, 4).arrayBuffer();
  const headerBytes = new Uint8Array(headerSlice);
  if (headerBytes.length < 4 || headerBytes[0] !== 0x50 || headerBytes[1] !== 0x4b) {
    throw new Error(
      'This file is not a valid ZIP archive. Please upload a standard .zip application file.'
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new Error(
      'Unable to read this ZIP archive. It may be corrupted or encrypted with a password.'
    );
  }

  const rawFiles: Array<{ path: string; zipObj: JSZip.JSZipObject }> = [];
  let skippedJunkCount = 0;

  zip.forEach((relativePath, zipObj) => {
    if (zipObj.dir) return;
    if (isJunkEntry(relativePath)) {
      skippedJunkCount++;
      return;
    }
    rawFiles.push({ path: relativePath, zipObj });
  });

  if (rawFiles.length === 0) {
    throw new Error('The uploaded ZIP archive does not contain any application files.');
  }

  const rootPrefix = stripSingleRootFolder(rawFiles.map((f) => f.path));
  const normalizedList = rawFiles.map((f) => ({
    originalPath: f.path,
    normalizedPath: rootPrefix ? f.path.slice(rootPrefix.length) : f.path,
    zipObj: f.zipObj,
  }));

  const lowerPaths = normalizedList.map((f) => f.normalizedPath.toLowerCase());

  const hasDexFiles = lowerPaths.some((p) => p.endsWith('.dex'));
  const hasGradle = lowerPaths.some((p) => p.endsWith('build.gradle') || p.endsWith('build.gradle.kts'));
  const hasExistingManifest = lowerPaths.some(
    (p) => p === 'androidmanifest.xml' || p.endsWith('/androidmanifest.xml')
  );
  const hasCapacitorOrCordova = lowerPaths.some(
    (p) =>
      p.includes('capacitor.config') ||
      p === 'config.xml' ||
      p.endsWith('/config.xml')
  );
  const hasHtml = lowerPaths.some((p) => p === 'index.html' || p.endsWith('/index.html'));

  let projectType: ProjectType = 'general-app';
  if (hasDexFiles) {
    projectType = 'apk-archive';
  } else if (hasGradle || hasExistingManifest) {
    projectType = 'android-studio';
  } else if (hasCapacitorOrCordova) {
    projectType = 'cordova-capacitor';
  } else if (hasHtml) {
    projectType = 'web-pwa';
  }

  let detectedAppName = deriveAppNameFromFilename(file.name);
  let detectedPackage = derivePackageFromName(detectedAppName);
  let detectedVersionName = '1.0.0';
  let detectedVersionCode = 1;
  let detectedMinSdk = 24;
  let detectedTargetSdk = 34;

  const packageJsonEntry = normalizedList.find(
    (f) => f.normalizedPath.toLowerCase() === 'package.json'
  );
  if (packageJsonEntry) {
    try {
      const text = await packageJsonEntry.zipObj.async('text');
      const parsed = JSON.parse(text);
      if (typeof parsed.name === 'string' && parsed.name.trim()) {
        detectedAppName = deriveAppNameFromFilename(parsed.name);
        detectedPackage = derivePackageFromName(parsed.name);
      }
      if (typeof parsed.version === 'string' && /^\d+\.\d+/.test(parsed.version)) {
        detectedVersionName = parsed.version;
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  const webManifestEntry = normalizedList.find(
    (f) =>
      f.normalizedPath.toLowerCase() === 'manifest.json' ||
      f.normalizedPath.toLowerCase().endsWith('/manifest.json')
  );
  if (webManifestEntry) {
    try {
      const text = await webManifestEntry.zipObj.async('text');
      const parsed = JSON.parse(text);
      if (typeof parsed.name === 'string' && parsed.name.trim()) {
        detectedAppName = parsed.name.trim();
        detectedPackage = derivePackageFromName(detectedAppName);
      } else if (typeof parsed.short_name === 'string' && parsed.short_name.trim()) {
        detectedAppName = parsed.short_name.trim();
      }
    } catch {
      // Ignore malformed manifest.json
    }
  }

  const gradleEntry = normalizedList.find(
    (f) =>
      f.normalizedPath.toLowerCase().endsWith('app/build.gradle') ||
      f.normalizedPath.toLowerCase().endsWith('app/build.gradle.kts') ||
      f.normalizedPath.toLowerCase() === 'build.gradle'
  );
  if (gradleEntry) {
    try {
      const text = await gradleEntry.zipObj.async('text');
      const appIdMatch = text.match(/applicationId\s*=?\s*["']([a-z][a-z0-9_.]+)["']/);
      if (appIdMatch && isValidPackageName(appIdMatch[1])) {
        detectedPackage = appIdMatch[1];
      }
      const vNameMatch = text.match(/versionName\s*=?\s*["']([^"']+)["']/);
      if (vNameMatch) detectedVersionName = vNameMatch[1];
      const vCodeMatch = text.match(/versionCode\s*=?\s*(\d+)/);
      if (vCodeMatch) detectedVersionCode = parseInt(vCodeMatch[1], 10) || 1;
      const minSdkMatch = text.match(/minSdk(?:Version)?\s*=?\s*(\d+)/);
      if (minSdkMatch) detectedMinSdk = Math.min(34, Math.max(21, parseInt(minSdkMatch[1], 10)));
      const targetSdkMatch = text.match(/targetSdk(?:Version)?\s*=?\s*(\d+)/);
      if (targetSdkMatch)
        detectedTargetSdk = Math.min(35, Math.max(28, parseInt(targetSdkMatch[1], 10)));
    } catch {
      // Ignore unreadable gradle file
    }
  }

  const xmlManifestEntry = normalizedList.find(
    (f) =>
      f.normalizedPath.toLowerCase() === 'androidmanifest.xml' ||
      f.normalizedPath.toLowerCase().endsWith('/androidmanifest.xml')
  );
  if (xmlManifestEntry) {
    try {
      const text = await xmlManifestEntry.zipObj.async('text');
      if (text.includes('<manifest')) {
        const pkgMatch = text.match(/package=["']([a-z][a-z0-9_.]+)["']/);
        if (pkgMatch && isValidPackageName(pkgMatch[1])) {
          detectedPackage = pkgMatch[1];
        }
        const labelMatch = text.match(/android:label=["']([^@][^"']+)["']/);
        if (labelMatch) detectedAppName = labelMatch[1];
      }
    } catch {
      // Binary AXML or unreadable
    }
  }

  const entries: ZipEntryInfo[] = [];
  let totalUncompressedSize = 0;

  for (const item of normalizedList) {
    const internalData = (item.zipObj as unknown as { _data?: { uncompressedSize?: number } })._data;
    let size = internalData?.uncompressedSize ?? 0;
    if (!size) {
      const bytes = await item.zipObj.async('uint8array');
      size = bytes.byteLength;
    }
    totalUncompressedSize += size;
    const { mappedPath, category } = classifyAndMapEntry(item.normalizedPath, projectType);
    entries.push({
      originalPath: item.originalPath,
      normalizedPath: item.normalizedPath,
      mappedPath,
      category,
      size,
    });
  }

  // Detect primary HTML entry inside base/assets/... for WebView runtime DEX
  const htmlCandidate =
    entries.find((e) => e.mappedPath.toLowerCase() === 'base/assets/www/index.html') ||
    entries.find((e) => e.mappedPath.toLowerCase().endsWith('/index.html')) ||
    entries.find((e) => e.mappedPath.toLowerCase().endsWith('.html'));
  const detectedEntryHtml = htmlCandidate
    ? htmlCandidate.mappedPath.replace(/^base\/assets\//, '')
    : null;

  // Detect candidate PNG icon inside source ZIP
  const iconCandidate =
    entries.find((e) => /ic_launcher\.png$/i.test(e.normalizedPath)) ||
    entries.find((e) => /(?:app[-_]?icon|icon-512|icon-192|logo)\.png$/i.test(e.normalizedPath));
  const detectedIconEntryPath = iconCandidate ? iconCandidate.originalPath : null;

  return {
    fileName: file.name,
    fileSize: file.size,
    projectType,
    projectTypeLabel: getProjectTypeLabel(projectType),
    entries,
    suggestedConfig: {
      appName: detectedAppName,
      packageName: detectedPackage,
      versionName: detectedVersionName,
      versionCode: detectedVersionCode,
      minSdkVersion: detectedMinSdk,
      targetSdkVersion: detectedTargetSdk,
      splitAbi: true,
      splitDensity: true,
      splitLanguage: true,
      compression: 'balanced',
      includeSigningMetadata: true,
      keyAlias: 'upload-key',
      organization: 'WPWebpole',
    },
    hasExistingManifest,
    hasDexFiles,
    detectedEntryHtml,
    detectedIconEntryPath,
    fileCount: entries.length,
    totalUncompressedSize,
    skippedJunkCount,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildDecodedManifestXmlPreview(
  config: BundleConfigOptions,
  activityClassName: string
): string {
  const safePkg = escapeXml(config.packageName.trim());
  const safeVersionName = escapeXml(config.versionName.trim() || '1.0.0');

  return `<!-- Compiled into binary aapt.pb.XmlNode protobuf inside base/manifest/AndroidManifest.xml -->
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="${safePkg}"
    android:versionCode="${config.versionCode}"
    android:versionName="${safeVersionName}"
    android:compileSdkVersion="${config.targetSdkVersion}"
    android:compileSdkVersionCodename="${config.targetSdkVersion}">

    <uses-sdk
        android:minSdkVersion="${config.minSdkVersion}"
        android:targetSdkVersion="${config.targetSdkVersion}" />

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />

    <application
        android:allowBackup="true"
        android:label="@string/app_name"
        android:icon="@mipmap/ic_launcher"
        android:supportsRtl="true"
        android:usesCleartextTraffic="false">

        <activity
            android:name="${escapeXml(activityClassName)}"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`;
}

export async function convertZipToAab(
  sourceFile: File,
  inspected: InspectedZip,
  config: BundleConfigOptions,
  onProgress: (progress: ConversionProgress) => void,
  customIconPng?: Uint8Array | null
): Promise<ConvertedBundleResult> {
  const startTime = performance.now();
  const totalStages = 6;

  // Stage 1: Load source ZIP
  onProgress({
    stage: 1,
    totalStages,
    label: 'Reading source ZIP archive',
    detail: `Unpacking ${inspected.fileCount} application files from ${sourceFile.name}`,
    percent: 10,
  });

  const sourceZip = await JSZip.loadAsync(sourceFile);
  const aabZip = new JSZip();
  const outputEntries: OutputEntryInfo[] = [];
  const manifestDigestEntries: Array<{ path: string; digest: string }> = [];

  const addFileToBundle = async (
    path: string,
    content: Uint8Array | string,
    category: string
  ) => {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
    aabZip.file(path, bytes);
    outputEntries.push({ path, size: bytes.byteLength, category });
    const digest = await sha256Base64(bytes);
    manifestDigestEntries.push({ path, digest });
  };

  // Stage 2: Compile Protobuf BundleConfig.pb, resources.pb, and binary AndroidManifest.xml
  onProgress({
    stage: 2,
    totalStages,
    label: 'Compiling protobuf BundleConfig.pb, resources.pb & AndroidManifest.xml',
    detail: `Encoding aapt.pb.XmlNode & aapt.pb.ResourceTable for ${config.packageName.trim()}`,
    percent: 25,
  });

  const activityClassName = inspected.hasDexFiles
    ? `${config.packageName.trim()}.MainActivity`
    : 'com.wpwebpole.runtime.WebAppActivity';

  const bundleConfigPb = compileBundleConfigPb({
    splitAbi: config.splitAbi,
    splitDensity: config.splitDensity,
    splitLanguage: config.splitLanguage,
  });
  await addFileToBundle('BundleConfig.pb', bundleConfigPb, 'config');

  const resourcesPb = compileResourcesPb(
    config.packageName.trim(),
    config.appName.trim() || 'WPWebpole App'
  );
  await addFileToBundle('base/resources.pb', resourcesPb, 'resources');

  const manifestProto = compileAndroidManifestProto({
    packageName: config.packageName.trim(),
    appName: config.appName.trim() || 'WPWebpole App',
    versionName: config.versionName.trim() || '1.0.0',
    versionCode: config.versionCode,
    minSdkVersion: config.minSdkVersion,
    targetSdkVersion: config.targetSdkVersion,
    activityClassName,
    useExistingDex: inspected.hasDexFiles,
  });
  await addFileToBundle('base/manifest/AndroidManifest.xml', manifestProto, 'manifest');

  const generatedManifestXml = buildDecodedManifestXmlPreview(config, activityClassName);

  // Stage 3: Compile Dalvik DEX 035 executable + prepare PNG app icon
  const entryAssetPath = inspected.detectedEntryHtml || 'www/index.html';
  const entryAssetUrl = `file:///android_asset/${entryAssetPath}`;

  onProgress({
    stage: 3,
    totalStages,
    label: inspected.hasDexFiles
      ? 'Preserving compiled classes.dex & launcher icon'
      : 'Assembling Dalvik DEX 035 WebView runtime (classes.dex)',
    detail: inspected.hasDexFiles
      ? 'Using existing DEX bytecode from uploaded archive'
      : `Compiling com.wpwebpole.runtime.WebAppActivity → ${entryAssetUrl}`,
    percent: 42,
  });

  let primaryDexBytes: Uint8Array;
  let dexSource: 'compiled-webview' | 'source-zip' = 'compiled-webview';

  if (inspected.hasDexFiles) {
    dexSource = 'source-zip';
    const firstDexEntry = inspected.entries.find((e) => e.category === 'dex');
    const dexZipObj = firstDexEntry ? sourceZip.file(firstDexEntry.originalPath) : null;
    primaryDexBytes = dexZipObj
      ? await dexZipObj.async('uint8array')
      : await compileWebViewDex(entryAssetUrl);
  } else {
    primaryDexBytes = await compileWebViewDex(entryAssetUrl);
    await addFileToBundle('base/dex/classes.dex', primaryDexBytes, 'dex');
  }

  // Resolve real PNG app icon
  let launcherIconPng: Uint8Array | null = customIconPng ?? null;
  if (!launcherIconPng && inspected.detectedIconEntryPath) {
    const iconObj = sourceZip.file(inspected.detectedIconEntryPath);
    if (iconObj) {
      const candidate = await iconObj.async('uint8array');
      if (
        candidate.length > 32 &&
        candidate[0] === 0x89 &&
        candidate[1] === 0x50 &&
        candidate[2] === 0x4e &&
        candidate[3] === 0x47
      ) {
        launcherIconPng = candidate;
      }
    }
  }
  if (!launcherIconPng) {
    launcherIconPng = await generateDefaultLauncherIconPng(config.appName);
  }
  await addFileToBundle('base/res/mipmap-xxhdpi-v4/ic_launcher.png', launcherIconPng, 'res');

  // Stage 4: Map & package all source ZIP files into base/ module
  const usedPaths = new Set<string>([
    'BundleConfig.pb',
    'base/resources.pb',
    'base/manifest/AndroidManifest.xml',
    'base/res/mipmap-xxhdpi-v4/ic_launcher.png',
    ...(dexSource === 'compiled-webview' ? ['base/dex/classes.dex'] : []),
  ]);

  for (let i = 0; i < inspected.entries.length; i++) {
    const entry = inspected.entries[i];
    const zipObj = sourceZip.file(entry.originalPath);
    if (!zipObj) continue;

    let targetPath = entry.mappedPath;
    if (usedPaths.has(targetPath)) {
      if (targetPath === 'base/manifest/AndroidManifest.xml') {
        targetPath = 'base/root/source-AndroidManifest.xml';
      } else {
        targetPath = `base/root/extra_${i}_${entry.normalizedPath.split('/').pop() || 'file'}`;
      }
    }
    usedPaths.add(targetPath);

    const bytes = await zipObj.async('uint8array');
    await addFileToBundle(targetPath, bytes, entry.category);

    if (i % 12 === 0 || i === inspected.entries.length - 1) {
      const mapPercent = 45 + Math.round(((i + 1) / inspected.entries.length) * 20);
      onProgress({
        stage: 4,
        totalStages,
        label: 'Packaging application assets & resources',
        detail: `Mapped ${i + 1} of ${inspected.entries.length} files (${entry.normalizedPath})`,
        percent: mapPercent,
      });
    }
  }

  // Stage 5: Compute SHA-256 MANIFEST.MF + .SF + genuine PKCS#7 RSA-2048 X.509 signature
  onProgress({
    stage: 5,
    totalStages,
    label: 'Signing bundle with SHA-256 & RSA-2048 PKCS#7',
    detail: `Generating META-INF/MANIFEST.MF, .SF, and X.509 v3 .RSA signature block`,
    percent: 72,
  });

  const mfLines: string[] = [
    'Manifest-Version: 1.0',
    'Created-By: WPWebpole AAB Binary Compiler',
    '',
  ];

  for (const item of manifestDigestEntries) {
    mfLines.push(`Name: ${item.path}`);
    mfLines.push(`SHA-256-Digest: ${item.digest}`);
    mfLines.push('');
  }

  const manifestMfContent = mfLines.join('\r\n');
  const mfBytes = new TextEncoder().encode(manifestMfContent);
  aabZip.file('META-INF/MANIFEST.MF', mfBytes);
  outputEntries.push({
    path: 'META-INF/MANIFEST.MF',
    size: mfBytes.byteLength,
    category: 'signature',
  });

  let pkcs7Der: Uint8Array | undefined;
  let certFingerprintSha256: string | null = null;

  if (config.includeSigningMetadata) {
    const mfDigest = await sha256Base64(mfBytes);
    const sfLines: string[] = [
      'Signature-Version: 1.0',
      'Created-By: WPWebpole AAB Binary Compiler',
      `SHA-256-Digest-Manifest: ${mfDigest}`,
      '',
    ];

    for (const item of manifestDigestEntries) {
      const sectionStr = `Name: ${item.path}\r\nSHA-256-Digest: ${item.digest}\r\n\r\n`;
      const sectionDigest = await sha256Base64(new TextEncoder().encode(sectionStr));
      sfLines.push(`Name: ${item.path}`);
      sfLines.push(`SHA-256-Digest: ${sectionDigest}`);
      sfLines.push('');
    }

    const sfBytes = new TextEncoder().encode(sfLines.join('\r\n'));
    const aliasSafe =
      (config.keyAlias.trim() || 'WPWEBPOLE')
        .toUpperCase()
        .replace(/[^A-Z0-9_]/g, '')
        .slice(0, 10) || 'WPWEBPOLE';

    const sfPath = `META-INF/${aliasSafe}.SF`;
    aabZip.file(sfPath, sfBytes);
    outputEntries.push({ path: sfPath, size: sfBytes.byteLength, category: 'signature' });

    const signed = await signSfWithPkcs7Rsa(
      sfBytes,
      config.appName.trim() || 'WPWebpole App',
      config.organization.trim() || 'WPWebpole'
    );
    pkcs7Der = signed.pkcs7Der;
    certFingerprintSha256 = signed.certFingerprintSha256;

    const rsaPath = `META-INF/${aliasSafe}.RSA`;
    aabZip.file(rsaPath, pkcs7Der);
    outputEntries.push({ path: rsaPath, size: pkcs7Der.byteLength, category: 'signature' });
  }

  // Self-verify all compiled binary artifacts
  const verification = verifyCompiledArtifacts({
    bundleConfigPb,
    manifestProto,
    resourcesPb,
    dexBytes: primaryDexBytes,
    iconPng: launcherIconPng,
    pkcs7Der,
  });

  // Stage 6: Compress final .aab archive
  onProgress({
    stage: 6,
    totalStages,
    label: 'Compressing & verifying final .AAB bundle',
    detail: 'Writing DEFLATE archive and computing final SHA-256 checksum',
    percent: 84,
  });

  const compressionMode = config.compression === 'store' ? 'STORE' : 'DEFLATE';
  const compressionLevel = config.compression === 'maximum' ? 9 : 6;

  const blob = await aabZip.generateAsync(
    {
      type: 'blob',
      mimeType: 'application/octet-stream',
      compression: compressionMode,
      compressionOptions: { level: compressionLevel },
    },
    (meta) => {
      const scaled = 84 + Math.round((meta.percent / 100) * 14);
      onProgress({
        stage: 6,
        totalStages,
        label: 'Compressing & verifying final .AAB bundle',
        detail: meta.currentFile
          ? `Compressing ${meta.currentFile}`
          : 'Finalizing bundle archive',
        percent: Math.min(98, scaled),
      });
    }
  );

  const arrayBuffer = await blob.arrayBuffer();
  const finalSha256 = await sha256Hex(arrayBuffer);
  const slug = sanitizeSlug(config.appName);
  const versionSlug = config.versionName.trim().replace(/[^a-zA-Z0-9._-]/g, '') || '1.0.0';
  const outputFileName = `${slug}-v${versionSlug}.aab`;
  const downloadUrl = URL.createObjectURL(blob);
  const durationMs = Math.max(120, Math.round(performance.now() - startTime));

  onProgress({
    stage: 6,
    totalStages,
    label: 'Android App Bundle compiled & verified',
    detail: `${outputFileName} (${formatBytes(blob.size)})`,
    percent: 100,
  });

  outputEntries.sort((a, b) => a.path.localeCompare(b.path));

  return {
    outputFileName,
    blob,
    downloadUrl,
    outputSize: blob.size,
    sourceSize: sourceFile.size,
    sha256: finalSha256,
    certFingerprintSha256,
    totalFiles: outputEntries.length,
    generatedManifestXml,
    manifestMfContent,
    outputEntries,
    config: { ...config },
    verification,
    dexSource,
    activityClassName,
    entryAssetUrl,
    createdAt: new Date().toISOString(),
    durationMs,
  };
}

export async function createSampleAppZip(): Promise<File> {
  const zip = new JSZip();

  zip.file(
    'package.json',
    JSON.stringify(
      {
        name: 'wpwebpole-shop-mobile',
        version: '2.1.0',
        description: 'Sample mobile commerce web application',
      },
      null,
      2
    )
  );

  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        name: 'WPWebpole Shop',
        short_name: 'WPShop',
        start_url: '/index.html',
        display: 'standalone',
        theme_color: '#0052FF',
        background_color: '#FFFFFF',
      },
      null,
      2
    )
  );

  zip.file(
    'index.html',
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>WPWebpole Shop</title>
  <link rel="stylesheet" href="assets/styles.css" />
</head>
<body>
  <main id="app">
    <h1>WPWebpole Shop</h1>
    <p>Compiled into a real Android App Bundle with WPWebpole AAB.</p>
  </main>
  <script src="assets/app.js"></script>
</body>
</html>
`
  );

  zip.file(
    'assets/styles.css',
    `body { margin: 0; font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; }
main { max-width: 640px; margin: 48px auto; padding: 24px; }
`
  );

  zip.file(
    'assets/app.js',
    `document.addEventListener('DOMContentLoaded', () => {
  console.log('WPWebpole Shop initialized');
});
`
  );

  zip.file(
    'res/values/strings.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <string name="app_name">WPWebpole Shop</string>
</resources>
`
  );

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return new File([blob], 'wpwebpole-shop-app.zip', { type: 'application/zip' });
}

// --- Local Conversion History Helpers ---

export function loadConversionHistory(): ConversionHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveConversionHistoryItem(item: ConversionHistoryItem): ConversionHistoryItem[] {
  const existing = loadConversionHistory();
  const updated = [item, ...existing.filter((i) => i.id !== item.id)].slice(0, 12);
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export function clearConversionHistory(): void {
  try {
    localStorage.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
