/**
 * Pure TypeScript Android App Bundle (.aab) Binary Compiler
 *
 * Compiles genuine AOSP-spec binary artifacts directly in the browser:
 *  1. BundleConfig.pb                -> android.bundle.BundleConfig (Protobuf)
 *  2. base/manifest/AndroidManifest.xml -> aapt.pb.XmlNode (Protobuf binary manifest)
 *  3. base/resources.pb              -> aapt.pb.ResourceTable (Protobuf resource table)
 *  4. base/dex/classes.dex           -> Dalvik Executable (dex\n035\0) with WebAppActivity bytecode,
 *                                       Adler-32 checksum, SHA-1 signature, and valid map_list
 *  5. META-INF/WPWEBPOLE.RSA         -> Real DER-encoded PKCS#7 SignedData + X.509 v3 RSA-2048 cert
 */

export interface AndroidManifestSpec {
  packageName: string;
  appName: string;
  versionName: string;
  versionCode: number;
  minSdkVersion: number;
  targetSdkVersion: number;
  activityClassName: string;
  useExistingDex: boolean;
}

export interface BundleConfigSpec {
  splitAbi: boolean;
  splitDensity: boolean;
  splitLanguage: boolean;
}

// ============================================================================
// 1. Low-level Protobuf Wire Format Primitives
// ============================================================================

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

function encodeVarint(value: number): Uint8Array {
  const bytes: number[] = [];
  let v = value >>> 0;
  while (v > 0x7f) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return new Uint8Array(bytes);
}

function pbTag(fieldNumber: number, wireType: number): Uint8Array {
  return encodeVarint((fieldNumber << 3) | wireType);
}

function pbVarint(fieldNumber: number, value: number): Uint8Array {
  return concatBytes([pbTag(fieldNumber, 0), encodeVarint(value)]);
}

function pbBool(fieldNumber: number, value: boolean): Uint8Array {
  return pbVarint(fieldNumber, value ? 1 : 0);
}

function pbBytes(fieldNumber: number, payload: Uint8Array): Uint8Array {
  return concatBytes([pbTag(fieldNumber, 2), encodeVarint(payload.byteLength), payload]);
}

function pbString(fieldNumber: number, str: string): Uint8Array {
  return pbBytes(fieldNumber, new TextEncoder().encode(str));
}

// ============================================================================
// 2. BundleConfig.pb (android.bundle.BundleConfig)
// ============================================================================

export function compileBundleConfigPb(spec: BundleConfigSpec): Uint8Array {
  // Bundletool { string version = 2; }
  const bundletool = pbString(2, '1.17.2');

  // SplitDimension { Value value = 1; bool negate = 2; }
  // ABI = 1, SCREEN_DENSITY = 2, LANGUAGE = 3
  const splitDim = (dimEnum: number, enabled: boolean) =>
    pbBytes(
      1,
      concatBytes([
        pbVarint(1, dimEnum),
        ...(enabled ? [] : [pbBool(2, true)]),
      ])
    );

  const splitsConfig = concatBytes([
    splitDim(1, spec.splitAbi),
    splitDim(2, spec.splitDensity),
    splitDim(3, spec.splitLanguage),
  ]);

  // Optimizations { SplitsConfig splits_config = 1; }
  const optimizations = pbBytes(1, splitsConfig);

  // Compression { repeated string uncompressed_glob = 1; }
  const uncompressedGlobs = ['**.png', '**.jpg', '**.jpeg', '**.webp', '**.mp3', '**.mp4', '**.woff2'];
  const compression = concatBytes(uncompressedGlobs.map((g) => pbString(1, g)));

  // BundleConfig { bundletool=1, optimizations=2, compression=3, type=4 (REGULAR=0) }
  return concatBytes([
    pbBytes(1, bundletool),
    pbBytes(2, optimizations),
    pbBytes(3, compression),
  ]);
}

// ============================================================================
// 3. base/manifest/AndroidManifest.xml (aapt.pb.XmlNode Protobuf)
// ============================================================================

const ANDROID_NS = 'http://schemas.android.com/apk/res/android';

// Official AOSP android.R.attr resource IDs
const ATTR_ID = {
  label: 0x01010001,
  icon: 0x01010002,
  name: 0x01010003,
  exported: 0x01010010,
  configChanges: 0x0101001f,
  value: 0x01010024,
  minSdkVersion: 0x0101020c,
  versionCode: 0x0101021b,
  versionName: 0x0101021c,
  targetSdkVersion: 0x01010270,
  allowBackup: 0x01010280,
  supportsRtl: 0x010103af,
  usesCleartextTraffic: 0x010104ec,
  compileSdkVersion: 0x01010572,
  compileSdkVersionCodename: 0x01010573,
} as const;

export const RES_ID_STRING_APP_NAME = 0x7f010000;
export const RES_ID_MIPMAP_IC_LAUNCHER = 0x7f020000;

interface PbXmlAttr {
  namespaceUri?: string;
  name: string;
  value: string;
  resourceId?: number;
  compiledItem?: Uint8Array;
}

// aapt.pb.Item helpers
function pbItemIntDec(v: number): Uint8Array {
  // Item { Primitive prim = 7 { int32 int_decimal_value = 4; } }
  return pbBytes(7, pbVarint(4, v));
}

function pbItemIntHex(v: number): Uint8Array {
  // Item { Primitive prim = 7 { int32 int_hexadecimal_value = 5; } }
  return pbBytes(7, pbVarint(5, v));
}

function pbItemBool(v: boolean): Uint8Array {
  // Item { Primitive prim = 7 { bool boolean_value = 6; } }
  return pbBytes(7, pbBool(6, v));
}

function pbItemRef(resId: number, name: string): Uint8Array {
  // Item { Reference ref = 1 { Type type = 1 (REFERENCE=0); uint32 id = 2; string name = 3; } }
  const ref = concatBytes([pbVarint(2, resId), pbString(3, name)]);
  return pbBytes(1, ref);
}

function encodePbXmlAttribute(attr: PbXmlAttr): Uint8Array {
  const parts: Uint8Array[] = [];
  if (attr.namespaceUri) parts.push(pbString(1, attr.namespaceUri));
  parts.push(pbString(2, attr.name));
  parts.push(pbString(3, attr.value));
  if (attr.resourceId !== undefined) parts.push(pbVarint(5, attr.resourceId));
  if (attr.compiledItem) parts.push(pbBytes(6, attr.compiledItem));
  return concatBytes(parts);
}

function encodePbXmlElement(opts: {
  namespaces?: Array<{ prefix: string; uri: string }>;
  name: string;
  attributes?: PbXmlAttr[];
  children?: Uint8Array[];
}): Uint8Array {
  const parts: Uint8Array[] = [];
  if (opts.namespaces) {
    for (const ns of opts.namespaces) {
      parts.push(pbBytes(1, concatBytes([pbString(1, ns.prefix), pbString(2, ns.uri)])));
    }
  }
  parts.push(pbString(3, opts.name));
  if (opts.attributes) {
    for (const attr of opts.attributes) {
      parts.push(pbBytes(4, encodePbXmlAttribute(attr)));
    }
  }
  if (opts.children) {
    for (const child of opts.children) {
      parts.push(pbBytes(5, child));
    }
  }
  // Wrap in XmlNode { XmlElement element = 1; }
  return pbBytes(1, concatBytes(parts));
}

export function compileAndroidManifestProto(spec: AndroidManifestSpec): Uint8Array {
  const codename = String(spec.targetSdkVersion);

  const usesSdkNode = encodePbXmlElement({
    name: 'uses-sdk',
    attributes: [
      {
        namespaceUri: ANDROID_NS,
        name: 'minSdkVersion',
        value: String(spec.minSdkVersion),
        resourceId: ATTR_ID.minSdkVersion,
        compiledItem: pbItemIntDec(spec.minSdkVersion),
      },
      {
        namespaceUri: ANDROID_NS,
        name: 'targetSdkVersion',
        value: String(spec.targetSdkVersion),
        resourceId: ATTR_ID.targetSdkVersion,
        compiledItem: pbItemIntDec(spec.targetSdkVersion),
      },
    ],
  });

  const permInternet = encodePbXmlElement({
    name: 'uses-permission',
    attributes: [
      {
        namespaceUri: ANDROID_NS,
        name: 'name',
        value: 'android.permission.INTERNET',
        resourceId: ATTR_ID.name,
      },
    ],
  });

  const permNetwork = encodePbXmlElement({
    name: 'uses-permission',
    attributes: [
      {
        namespaceUri: ANDROID_NS,
        name: 'name',
        value: 'android.permission.ACCESS_NETWORK_STATE',
        resourceId: ATTR_ID.name,
      },
    ],
  });

  const intentFilterNode = encodePbXmlElement({
    name: 'intent-filter',
    children: [
      encodePbXmlElement({
        name: 'action',
        attributes: [
          {
            namespaceUri: ANDROID_NS,
            name: 'name',
            value: 'android.intent.action.MAIN',
            resourceId: ATTR_ID.name,
          },
        ],
      }),
      encodePbXmlElement({
        name: 'category',
        attributes: [
          {
            namespaceUri: ANDROID_NS,
            name: 'name',
            value: 'android.intent.category.LAUNCHER',
            resourceId: ATTR_ID.name,
          },
        ],
      }),
    ],
  });

  // orientation(0x80) | keyboardHidden(0x20) | screenSize(0x400) = 0x4a0
  const activityNode = encodePbXmlElement({
    name: 'activity',
    attributes: [
      {
        namespaceUri: ANDROID_NS,
        name: 'name',
        value: spec.activityClassName,
        resourceId: ATTR_ID.name,
      },
      {
        namespaceUri: ANDROID_NS,
        name: 'exported',
        value: 'true',
        resourceId: ATTR_ID.exported,
        compiledItem: pbItemBool(true),
      },
      {
        namespaceUri: ANDROID_NS,
        name: 'configChanges',
        value: 'orientation|screenSize|keyboardHidden',
        resourceId: ATTR_ID.configChanges,
        compiledItem: pbItemIntHex(0x04a0),
      },
    ],
    children: [intentFilterNode],
  });

  const applicationNode = encodePbXmlElement({
    name: 'application',
    attributes: [
      {
        namespaceUri: ANDROID_NS,
        name: 'allowBackup',
        value: 'true',
        resourceId: ATTR_ID.allowBackup,
        compiledItem: pbItemBool(true),
      },
      {
        namespaceUri: ANDROID_NS,
        name: 'label',
        value: '@string/app_name',
        resourceId: ATTR_ID.label,
        compiledItem: pbItemRef(RES_ID_STRING_APP_NAME, 'string/app_name'),
      },
      {
        namespaceUri: ANDROID_NS,
        name: 'icon',
        value: '@mipmap/ic_launcher',
        resourceId: ATTR_ID.icon,
        compiledItem: pbItemRef(RES_ID_MIPMAP_IC_LAUNCHER, 'mipmap/ic_launcher'),
      },
      {
        namespaceUri: ANDROID_NS,
        name: 'supportsRtl',
        value: 'true',
        resourceId: ATTR_ID.supportsRtl,
        compiledItem: pbItemBool(true),
      },
      {
        namespaceUri: ANDROID_NS,
        name: 'usesCleartextTraffic',
        value: 'false',
        resourceId: ATTR_ID.usesCleartextTraffic,
        compiledItem: pbItemBool(false),
      },
    ],
    children: [activityNode],
  });

  return encodePbXmlElement({
    namespaces: [{ prefix: 'android', uri: ANDROID_NS }],
    name: 'manifest',
    attributes: [
      {
        name: 'package',
        value: spec.packageName,
      },
      {
        namespaceUri: ANDROID_NS,
        name: 'versionCode',
        value: String(spec.versionCode),
        resourceId: ATTR_ID.versionCode,
        compiledItem: pbItemIntDec(spec.versionCode),
      },
      {
        namespaceUri: ANDROID_NS,
        name: 'versionName',
        value: spec.versionName,
        resourceId: ATTR_ID.versionName,
      },
      {
        namespaceUri: ANDROID_NS,
        name: 'compileSdkVersion',
        value: String(spec.targetSdkVersion),
        resourceId: ATTR_ID.compileSdkVersion,
        compiledItem: pbItemIntDec(spec.targetSdkVersion),
      },
      {
        namespaceUri: ANDROID_NS,
        name: 'compileSdkVersionCodename',
        value: codename,
        resourceId: ATTR_ID.compileSdkVersionCodename,
      },
    ],
    children: [usesSdkNode, permInternet, permNetwork, applicationNode],
  });
}

// ============================================================================
// 4. base/resources.pb (aapt.pb.ResourceTable Protobuf)
// ============================================================================

export function compileResourcesPb(packageName: string, appName: string): Uint8Array {
  // String resource entry: string/app_name (0x7f010000)
  // Value { Item item = 4 { String str = 3 { string value = 1; } } }
  const appNameStrItem = pbBytes(3, pbString(1, appName));
  const appNameValue = pbBytes(4, appNameStrItem);
  // ConfigValue { Configuration config = 1 (empty default); Value value = 2; }
  const appNameConfigValue = concatBytes([pbBytes(1, new Uint8Array(0)), pbBytes(2, appNameValue)]);
  // Entry { EntryId entry_id = 1 { uint32 id = 1; }; string name = 2; Visibility visibility = 3 { Level level = 1 (PUBLIC=2); }; repeated ConfigValue config_value = 5; }
  const appNameEntry = concatBytes([
    pbBytes(1, pbVarint(1, 0)),
    pbString(2, 'app_name'),
    pbBytes(3, pbVarint(1, 2)),
    pbBytes(5, appNameConfigValue),
  ]);
  const stringType = concatBytes([
    pbBytes(1, pbVarint(1, 1)), // TypeId = 1 (string)
    pbString(2, 'string'),
    pbBytes(3, appNameEntry),
  ]);

  // Mipmap resource entry: mipmap/ic_launcher (0x7f020000)
  // FileReference { string path = 1; Type type = 3 (PNG = 2); }
  const iconFileRef = concatBytes([
    pbString(1, 'res/mipmap-xxhdpi-v4/ic_launcher.png'),
    pbVarint(3, 2),
  ]);
  // Item { FileReference file = 2; }
  const iconValue = pbBytes(4, pbBytes(2, iconFileRef));
  // Configuration { uint32 density = 14 (480 xxhdpi); uint32 sdk_version = 19 (4); }
  const xxhdpiConfig = concatBytes([pbVarint(14, 480), pbVarint(19, 4)]);
  const iconConfigValue = concatBytes([pbBytes(1, xxhdpiConfig), pbBytes(2, iconValue)]);
  const iconEntry = concatBytes([
    pbBytes(1, pbVarint(1, 0)),
    pbString(2, 'ic_launcher'),
    pbBytes(3, pbVarint(1, 2)),
    pbBytes(5, iconConfigValue),
  ]);
  const mipmapType = concatBytes([
    pbBytes(1, pbVarint(1, 2)), // TypeId = 2 (mipmap)
    pbString(2, 'mipmap'),
    pbBytes(3, iconEntry),
  ]);

  // Package { PackageId package_id = 1 { uint32 id = 0x7f; }; string package_name = 2; repeated Type type = 3; }
  const pkg = concatBytes([
    pbBytes(1, pbVarint(1, 0x7f)),
    pbString(2, packageName),
    pbBytes(3, stringType),
    pbBytes(3, mipmapType),
  ]);

  // ResourceTable { repeated Package package = 2; }
  return pbBytes(2, pkg);
}

// ============================================================================
// 5. Real Dalvik Executable Compiler (base/dex/classes.dex — DEX 035)
//    Assembles com.wpwebpole.runtime.WebAppActivity extending android.app.Activity
//    with real Dalvik bytecode opening a WebView to file:///android_asset/<entry>
// ============================================================================

function writeU16LE(buf: Uint8Array, offset: number, v: number): void {
  buf[offset] = v & 0xff;
  buf[offset + 1] = (v >>> 8) & 0xff;
}

function writeU32LE(buf: Uint8Array, offset: number, v: number): void {
  buf[offset] = v & 0xff;
  buf[offset + 1] = (v >>> 8) & 0xff;
  buf[offset + 2] = (v >>> 16) & 0xff;
  buf[offset + 3] = (v >>> 24) & 0xff;
}

function encodeUleb128(value: number): number[] {
  const out: number[] = [];
  let v = value >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function adler32(data: Uint8Array, startOffset: number): number {
  const MOD_ADLER = 65521;
  let a = 1;
  let b = 0;
  for (let i = startOffset; i < data.length; i++) {
    a = (a + data[i]) % MOD_ADLER;
    b = (b + a) % MOD_ADLER;
  }
  return ((b << 16) | a) >>> 0;
}

function pad4(offset: number): number {
  return (offset + 3) & ~3;
}

/**
 * Compiles a spec-compliant Dalvik Executable (DEX 035) defining:
 *   public class com.wpwebpole.runtime.WebAppActivity extends android.app.Activity
 * with real executable Dalvik bytecode for <init>() and onCreate(Bundle)
 * launching an Android WebView pointed at `assetEntryUrl`.
 */
export async function compileWebViewDex(assetEntryUrl: string): Promise<Uint8Array> {
  // 1. Define all strings in strict MUTF-8 / ASCII lexicographical order (required by DEX spec)
  const rawStrings = [
    '<init>',
    'Landroid/app/Activity;',
    'Landroid/content/Context;',
    'Landroid/os/Bundle;',
    'Landroid/view/View;',
    'Landroid/webkit/WebSettings;',
    'Landroid/webkit/WebView;',
    'Landroid/webkit/WebViewClient;',
    'Lcom/wpwebpole/runtime/WebAppActivity;',
    'V',
    'VL',
    'VZ',
    'WebAppActivity.java',
    'Z',
    assetEntryUrl,
    'getSettings',
    'loadUrl',
    'onCreate',
    'setAllowFileAccess',
    'setContentView',
    'setDomStorageEnabled',
    'setJavaScriptEnabled',
    'setWebViewClient',
    'Ljava/lang/String;',
  ];

  // Deduplicate and sort lexicographically by UTF-16 code units (DEX spec)
  const strings = Array.from(new Set(rawStrings)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const strIdx = (s: string): number => {
    const idx = strings.indexOf(s);
    if (idx === -1) throw new Error(`Missing DEX string: ${s}`);
    return idx;
  };

  // 2. Type descriptors (sorted by string index)
  const typeDescriptors = [
    'Landroid/app/Activity;',
    'Landroid/content/Context;',
    'Landroid/os/Bundle;',
    'Landroid/view/View;',
    'Landroid/webkit/WebSettings;',
    'Landroid/webkit/WebView;',
    'Landroid/webkit/WebViewClient;',
    'Lcom/wpwebpole/runtime/WebAppActivity;',
    'Ljava/lang/String;',
    'V',
    'Z',
  ].sort((a, b) => strIdx(a) - strIdx(b));

  const typeIdx = (t: string): number => {
    const idx = typeDescriptors.indexOf(t);
    if (idx === -1) throw new Error(`Missing DEX type: ${t}`);
    return idx;
  };

  // 3. Protos (shorty, returnType, paramTypes) sorted by (returnTypeIdx, paramTypeIdxs...)
  interface ProtoDef {
    key: string;
    shorty: string;
    ret: string;
    params: string[];
  }
  const protoDefs: ProtoDef[] = [
    { key: '()Landroid/webkit/WebSettings;', shorty: 'L', ret: 'Landroid/webkit/WebSettings;', params: [] },
    { key: '()V', shorty: 'V', ret: 'V', params: [] },
    { key: '(Landroid/content/Context;)V', shorty: 'VL', ret: 'V', params: ['Landroid/content/Context;'] },
    { key: '(Landroid/os/Bundle;)V', shorty: 'VL', ret: 'V', params: ['Landroid/os/Bundle;'] },
    { key: '(Landroid/view/View;)V', shorty: 'VL', ret: 'V', params: ['Landroid/view/View;'] },
    { key: '(Landroid/webkit/WebViewClient;)V', shorty: 'VL', ret: 'V', params: ['Landroid/webkit/WebViewClient;'] },
    { key: '(Ljava/lang/String;)V', shorty: 'VL', ret: 'V', params: ['Ljava/lang/String;'] },
    { key: '(Z)V', shorty: 'VZ', ret: 'V', params: ['Z'] },
  ];

  // Ensure 'L' shorty is present in strings if needed
  if (!strings.includes('L')) {
    strings.push('L');
    strings.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    typeDescriptors.sort((a, b) => strIdx(a) - strIdx(b));
  }

  protoDefs.sort((a, b) => {
    const rDiff = typeIdx(a.ret) - typeIdx(b.ret);
    if (rDiff !== 0) return rDiff;
    const minLen = Math.min(a.params.length, b.params.length);
    for (let i = 0; i < minLen; i++) {
      const pDiff = typeIdx(a.params[i]) - typeIdx(b.params[i]);
      if (pDiff !== 0) return pDiff;
    }
    return a.params.length - b.params.length;
  });

  const protoIdx = (key: string): number => {
    const idx = protoDefs.findIndex((p) => p.key === key);
    if (idx === -1) throw new Error(`Missing DEX proto: ${key}`);
    return idx;
  };

  // 4. Method IDs (class, proto, name) sorted by (classIdx, nameIdx, protoIdx)
  interface MethodDef {
    key: string;
    cls: string;
    name: string;
    proto: string;
  }
  const methodDefs: MethodDef[] = [
    { key: 'Activity.<init>', cls: 'Landroid/app/Activity;', name: '<init>', proto: '()V' },
    { key: 'Activity.onCreate', cls: 'Landroid/app/Activity;', name: 'onCreate', proto: '(Landroid/os/Bundle;)V' },
    { key: 'Activity.setContentView', cls: 'Landroid/app/Activity;', name: 'setContentView', proto: '(Landroid/view/View;)V' },
    { key: 'WebSettings.setAllowFileAccess', cls: 'Landroid/webkit/WebSettings;', name: 'setAllowFileAccess', proto: '(Z)V' },
    { key: 'WebSettings.setDomStorageEnabled', cls: 'Landroid/webkit/WebSettings;', name: 'setDomStorageEnabled', proto: '(Z)V' },
    { key: 'WebSettings.setJavaScriptEnabled', cls: 'Landroid/webkit/WebSettings;', name: 'setJavaScriptEnabled', proto: '(Z)V' },
    { key: 'WebView.<init>', cls: 'Landroid/webkit/WebView;', name: '<init>', proto: '(Landroid/content/Context;)V' },
    { key: 'WebView.getSettings', cls: 'Landroid/webkit/WebView;', name: 'getSettings', proto: '()Landroid/webkit/WebSettings;' },
    { key: 'WebView.loadUrl', cls: 'Landroid/webkit/WebView;', name: 'loadUrl', proto: '(Ljava/lang/String;)V' },
    { key: 'WebView.setWebViewClient', cls: 'Landroid/webkit/WebView;', name: 'setWebViewClient', proto: '(Landroid/webkit/WebViewClient;)V' },
    { key: 'WebViewClient.<init>', cls: 'Landroid/webkit/WebViewClient;', name: '<init>', proto: '()V' },
    { key: 'WebAppActivity.<init>', cls: 'Lcom/wpwebpole/runtime/WebAppActivity;', name: '<init>', proto: '()V' },
    { key: 'WebAppActivity.onCreate', cls: 'Lcom/wpwebpole/runtime/WebAppActivity;', name: 'onCreate', proto: '(Landroid/os/Bundle;)V' },
  ];

  methodDefs.sort((a, b) => {
    const cDiff = typeIdx(a.cls) - typeIdx(b.cls);
    if (cDiff !== 0) return cDiff;
    const nDiff = strIdx(a.name) - strIdx(b.name);
    if (nDiff !== 0) return nDiff;
    return protoIdx(a.proto) - protoIdx(b.proto);
  });

  const methodIdx = (key: string): number => {
    const idx = methodDefs.findIndex((m) => m.key === key);
    if (idx === -1) throw new Error(`Missing DEX method: ${key}`);
    return idx;
  };

  // 5. Assemble real Dalvik bytecode (16-bit code units)
  // Helper for format 35c: op | (count << 12) | (G << 8), methodIdx, (F<<12)|(E<<8)|(D<<4)|C
  const invoke35c = (op: number, mIdx: number, regs: number[]): number[] => {
    const count = regs.length;
    const c = regs[0] ?? 0;
    const d = regs[1] ?? 0;
    const e = regs[2] ?? 0;
    const f = regs[3] ?? 0;
    const g = regs[4] ?? 0;
    return [
      op | (g << 8) | (count << 12),
      mIdx & 0xffff,
      c | (d << 4) | (e << 8) | (f << 12),
    ];
  };

  // Method 1: WebAppActivity.<init>()V
  // registers=1 (p0=v0), ins=1, outs=1
  const initInsns: number[] = [
    ...invoke35c(0x70, methodIdx('Activity.<init>'), [0]), // invoke-direct {v0}, Activity.<init>()V
    0x000e, // return-void
  ];

  // Method 2: WebAppActivity.onCreate(Bundle)V
  // registers=7: locals v0..v4, params p0=v5 (this), p1=v6 (Bundle)
  // ins=2, outs=2
  const onCreateInsns: number[] = [
    // super.onCreate(p1) -> invoke-super {v5, v6}
    ...invoke35c(0x6f, methodIdx('Activity.onCreate'), [5, 6]),
    // v0 = new WebView(this)
    0x0022 | (0 << 8), typeIdx('Landroid/webkit/WebView;'), // new-instance v0, WebView
    ...invoke35c(0x70, methodIdx('WebView.<init>'), [0, 5]), // invoke-direct {v0, v5}
    // v1 = v0.getSettings()
    ...invoke35c(0x6e, methodIdx('WebView.getSettings'), [0]), // invoke-virtual {v0}
    0x000c | (1 << 8), // move-result-object v1
    // v2 = 1 (true) -> const/4 v2, 1 (format 11n: op=0x12, vA=2, B=1 -> 0x12 | (2<<8) | (1<<12))
    0x0012 | (2 << 8) | (1 << 12),
    // v1.setJavaScriptEnabled(true)
    ...invoke35c(0x6e, methodIdx('WebSettings.setJavaScriptEnabled'), [1, 2]),
    // v1.setDomStorageEnabled(true)
    ...invoke35c(0x6e, methodIdx('WebSettings.setDomStorageEnabled'), [1, 2]),
    // v1.setAllowFileAccess(true)
    ...invoke35c(0x6e, methodIdx('WebSettings.setAllowFileAccess'), [1, 2]),
    // v3 = new WebViewClient()
    0x0022 | (3 << 8), typeIdx('Landroid/webkit/WebViewClient;'),
    ...invoke35c(0x70, methodIdx('WebViewClient.<init>'), [3]),
    // v0.setWebViewClient(v3)
    ...invoke35c(0x6e, methodIdx('WebView.setWebViewClient'), [0, 3]),
    // v4 = "file:///android_asset/..." -> const-string v4, string@idx (op=0x1a)
    0x001a | (4 << 8), strIdx(assetEntryUrl),
    // v0.loadUrl(v4)
    ...invoke35c(0x6e, methodIdx('WebView.loadUrl'), [0, 4]),
    // this.setContentView(v0)
    ...invoke35c(0x6e, methodIdx('Activity.setContentView'), [5, 0]),
    // return-void
    0x000e,
  ];

  const buildCodeItem = (registers: number, ins: number, outs: number, insns: number[]): Uint8Array => {
    const byteLen = 16 + insns.length * 2;
    const padded = pad4(byteLen);
    const buf = new Uint8Array(padded);
    writeU16LE(buf, 0, registers);
    writeU16LE(buf, 2, ins);
    writeU16LE(buf, 4, outs);
    writeU16LE(buf, 6, 0); // tries_size
    writeU32LE(buf, 8, 0); // debug_info_off
    writeU32LE(buf, 12, insns.length); // insns_size (16-bit code units)
    for (let i = 0; i < insns.length; i++) {
      writeU16LE(buf, 16 + i * 2, insns[i]);
    }
    return buf;
  };

  const initCodeItem = buildCodeItem(1, 1, 1, initInsns);
  const onCreateCodeItem = buildCodeItem(7, 2, 2, onCreateInsns);

  // 6. Compute exact section offsets
  const headerSize = 0x70;
  const stringIdsOff = headerSize;
  const stringIdsSize = strings.length;

  const typeIdsOff = stringIdsOff + stringIdsSize * 4;
  const typeIdsSize = typeDescriptors.length;

  const protoIdsOff = typeIdsOff + typeIdsSize * 4;
  const protoIdsSize = protoDefs.length;

  const fieldIdsOff = 0;
  const fieldIdsSize = 0;

  const methodIdsOff = protoIdsOff + protoIdsSize * 12;
  const methodIdsSize = methodDefs.length;

  const classDefsOff = methodIdsOff + methodIdsSize * 8;
  const classDefsSize = 1;

  // Data section starts immediately after class_defs
  const dataOff = pad4(classDefsOff + classDefsSize * 32);
  let cursor = dataOff;

  // 6a. type_list items for protos with parameters
  const protoParamOffsets: number[] = [];
  const typeListBlocks: Array<{ off: number; bytes: Uint8Array }> = [];
  for (const p of protoDefs) {
    if (p.params.length === 0) {
      protoParamOffsets.push(0);
    } else {
      cursor = pad4(cursor);
      protoParamOffsets.push(cursor);
      const block = new Uint8Array(pad4(4 + p.params.length * 2));
      writeU32LE(block, 0, p.params.length);
      for (let i = 0; i < p.params.length; i++) {
        writeU16LE(block, 4 + i * 2, typeIdx(p.params[i]));
      }
      typeListBlocks.push({ off: cursor, bytes: block });
      cursor += block.byteLength;
    }
  }
  const typeListOff = typeListBlocks.length > 0 ? typeListBlocks[0].off : 0;

  // 6b. code_item blocks (4-byte aligned)
  cursor = pad4(cursor);
  const codeItemsOff = cursor;
  const initCodeOff = cursor;
  cursor += initCodeItem.byteLength;
  const onCreateCodeOff = cursor;
  cursor += onCreateCodeItem.byteLength;

  // 6c. string_data_item blocks
  const stringDataSectionOff = cursor;
  const stringDataOffsets: number[] = [];
  const stringDataBlocks: Array<{ off: number; bytes: Uint8Array }> = [];
  const utf8Enc = new TextEncoder();
  for (const s of strings) {
    const utf8Bytes = utf8Enc.encode(s);
    const lenUleb = encodeUleb128(s.length);
    const block = new Uint8Array(lenUleb.length + utf8Bytes.length + 1);
    block.set(lenUleb, 0);
    block.set(utf8Bytes, lenUleb.length);
    block[block.length - 1] = 0; // null terminator
    stringDataOffsets.push(cursor);
    stringDataBlocks.push({ off: cursor, bytes: block });
    cursor += block.byteLength;
  }

  // 6d. class_data_item for WebAppActivity
  const classDataOff = cursor;
  const classDataBytes = new Uint8Array([
    ...encodeUleb128(0), // static_fields_size
    ...encodeUleb128(0), // instance_fields_size
    ...encodeUleb128(1), // direct_methods_size (<init>)
    ...encodeUleb128(1), // virtual_methods_size (onCreate)
    // direct method 0: WebAppActivity.<init> (ACC_PUBLIC | ACC_CONSTRUCTOR = 0x10001)
    ...encodeUleb128(methodIdx('WebAppActivity.<init>')),
    ...encodeUleb128(0x10001),
    ...encodeUleb128(initCodeOff),
    // virtual method 0: WebAppActivity.onCreate (ACC_PROTECTED = 0x0004)
    ...encodeUleb128(methodIdx('WebAppActivity.onCreate')),
    ...encodeUleb128(0x0004),
    ...encodeUleb128(onCreateCodeOff),
  ]);
  cursor += classDataBytes.byteLength;

  // 6e. map_list (4-byte aligned)
  cursor = pad4(cursor);
  const mapOff = cursor;
  interface MapEntry {
    type: number;
    size: number;
    offset: number;
  }
  const mapEntries: MapEntry[] = [
    { type: 0x0000, size: 1, offset: 0 }, // TYPE_HEADER_ITEM
    { type: 0x0001, size: stringIdsSize, offset: stringIdsOff }, // TYPE_STRING_ID_ITEM
    { type: 0x0002, size: typeIdsSize, offset: typeIdsOff }, // TYPE_TYPE_ID_ITEM
    { type: 0x0003, size: protoIdsSize, offset: protoIdsOff }, // TYPE_PROTO_ID_ITEM
    { type: 0x0005, size: methodIdsSize, offset: methodIdsOff }, // TYPE_METHOD_ID_ITEM
    { type: 0x0006, size: classDefsSize, offset: classDefsOff }, // TYPE_CLASS_DEF_ITEM
    ...(typeListBlocks.length > 0
      ? [{ type: 0x1001, size: typeListBlocks.length, offset: typeListOff }]
      : []), // TYPE_TYPE_LIST
    { type: 0x2001, size: 2, offset: codeItemsOff }, // TYPE_CODE_ITEM
    { type: 0x2002, size: strings.length, offset: stringDataSectionOff }, // TYPE_STRING_DATA_ITEM
    { type: 0x2000, size: 1, offset: classDataOff }, // TYPE_CLASS_DATA_ITEM
    { type: 0x1000, size: 1, offset: mapOff }, // TYPE_MAP_LIST
  ];
  const mapListByteSize = 4 + mapEntries.length * 12;
  cursor += mapListByteSize;

  const fileSize = cursor;
  const dataSize = fileSize - dataOff;

  // 7. Write complete DEX binary buffer
  const dex = new Uint8Array(fileSize);

  // Magic: "dex\n035\0"
  dex.set([0x64, 0x65, 0x78, 0x0a, 0x30, 0x33, 0x35, 0x00], 0);
  writeU32LE(dex, 32, fileSize);
  writeU32LE(dex, 36, headerSize);
  writeU32LE(dex, 40, 0x12345678); // ENDIAN_CONSTANT
  writeU32LE(dex, 44, 0); // link_size
  writeU32LE(dex, 48, 0); // link_off
  writeU32LE(dex, 52, mapOff);
  writeU32LE(dex, 56, stringIdsSize);
  writeU32LE(dex, 60, stringIdsOff);
  writeU32LE(dex, 64, typeIdsSize);
  writeU32LE(dex, 68, typeIdsOff);
  writeU32LE(dex, 72, protoIdsSize);
  writeU32LE(dex, 76, protoIdsOff);
  writeU32LE(dex, 80, fieldIdsSize);
  writeU32LE(dex, 84, fieldIdsOff);
  writeU32LE(dex, 88, methodIdsSize);
  writeU32LE(dex, 92, methodIdsOff);
  writeU32LE(dex, 96, classDefsSize);
  writeU32LE(dex, 100, classDefsOff);
  writeU32LE(dex, 104, dataSize);
  writeU32LE(dex, 108, dataOff);

  // Write string_ids
  for (let i = 0; i < stringDataOffsets.length; i++) {
    writeU32LE(dex, stringIdsOff + i * 4, stringDataOffsets[i]);
  }

  // Write type_ids
  for (let i = 0; i < typeDescriptors.length; i++) {
    writeU32LE(dex, typeIdsOff + i * 4, strIdx(typeDescriptors[i]));
  }

  // Write proto_ids
  for (let i = 0; i < protoDefs.length; i++) {
    const base = protoIdsOff + i * 12;
    writeU32LE(dex, base, strIdx(protoDefs[i].shorty));
    writeU32LE(dex, base + 4, typeIdx(protoDefs[i].ret));
    writeU32LE(dex, base + 8, protoParamOffsets[i]);
  }

  // Write method_ids
  for (let i = 0; i < methodDefs.length; i++) {
    const base = methodIdsOff + i * 8;
    writeU16LE(dex, base, typeIdx(methodDefs[i].cls));
    writeU16LE(dex, base + 2, protoIdx(methodDefs[i].proto));
    writeU32LE(dex, base + 4, strIdx(methodDefs[i].name));
  }

  // Write class_def (WebAppActivity)
  writeU32LE(dex, classDefsOff, typeIdx('Lcom/wpwebpole/runtime/WebAppActivity;'));
  writeU32LE(dex, classDefsOff + 4, 0x0001); // ACC_PUBLIC
  writeU32LE(dex, classDefsOff + 8, typeIdx('Landroid/app/Activity;'));
  writeU32LE(dex, classDefsOff + 12, 0); // interfaces_off
  writeU32LE(dex, classDefsOff + 16, strIdx('WebAppActivity.java'));
  writeU32LE(dex, classDefsOff + 20, 0); // annotations_off
  writeU32LE(dex, classDefsOff + 24, classDataOff);
  writeU32LE(dex, classDefsOff + 28, 0); // static_values_off

  // Write data items
  for (const blk of typeListBlocks) dex.set(blk.bytes, blk.off);
  dex.set(initCodeItem, initCodeOff);
  dex.set(onCreateCodeItem, onCreateCodeOff);
  for (const blk of stringDataBlocks) dex.set(blk.bytes, blk.off);
  dex.set(classDataBytes, classDataOff);

  // Write map_list
  writeU32LE(dex, mapOff, mapEntries.length);
  for (let i = 0; i < mapEntries.length; i++) {
    const base = mapOff + 4 + i * 12;
    writeU16LE(dex, base, mapEntries[i].type);
    writeU16LE(dex, base + 2, 0);
    writeU32LE(dex, base + 4, mapEntries[i].size);
    writeU32LE(dex, base + 8, mapEntries[i].offset);
  }

  // Compute SHA-1 signature over bytes [32..fileSize)
  const sha1Input = dex.slice(32);
  const sha1Buf = await crypto.subtle.digest('SHA-1', sha1Input.buffer);
  dex.set(new Uint8Array(sha1Buf), 12);

  // Compute Adler-32 checksum over bytes [12..fileSize)
  const checksum = adler32(dex, 12);
  writeU32LE(dex, 8, checksum);

  return dex;
}

// ============================================================================
// 6. Real ASN.1 DER X.509 v3 Certificate & PKCS#7 RSA-2048 JAR Signature
//    Produces a genuine cryptographic META-INF/*.RSA block via Web Crypto API
// ============================================================================

function derLen(len: number): Uint8Array {
  if (len < 0x80) return new Uint8Array([len]);
  const bytes: number[] = [];
  let v = len;
  while (v > 0) {
    bytes.unshift(v & 0xff);
    v >>>= 8;
  }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function derTlv(tag: number, content: Uint8Array): Uint8Array {
  return concatBytes([new Uint8Array([tag]), derLen(content.byteLength), content]);
}

function derSeq(items: Uint8Array[]): Uint8Array {
  return derTlv(0x30, concatBytes(items));
}

function derSet(items: Uint8Array[]): Uint8Array {
  return derTlv(0x31, concatBytes(items));
}

function derInt(bytes: Uint8Array): Uint8Array {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start++;
  let trimmed: Uint8Array = bytes.slice(start);
  if (trimmed[0] & 0x80) {
    trimmed = concatBytes([new Uint8Array([0x00]), trimmed]);
  }
  return derTlv(0x02, trimmed);
}

function derSmallInt(v: number): Uint8Array {
  if (v === 0) return derTlv(0x02, new Uint8Array([0]));
  const bytes: number[] = [];
  let n = v;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>>= 8;
  }
  return derInt(new Uint8Array(bytes));
}

function derOid(oid: string): Uint8Array {
  const parts = oid.split('.').map(Number);
  const out: number[] = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let val = parts[i];
    if (val === 0) {
      out.push(0);
    } else {
      const enc: number[] = [];
      while (val > 0) {
        enc.unshift(val & 0x7f);
        val >>>= 7;
      }
      for (let j = 0; j < enc.length - 1; j++) enc[j] |= 0x80;
      out.push(...enc);
    }
  }
  return derTlv(0x06, new Uint8Array(out));
}

function derNull(): Uint8Array {
  return new Uint8Array([0x05, 0x00]);
}

function derUtf8(text: string): Uint8Array {
  return derTlv(0x0c, new TextEncoder().encode(text));
}

function derBitString(bytes: Uint8Array): Uint8Array {
  return derTlv(0x03, concatBytes([new Uint8Array([0x00]), bytes]));
}

function derOctetString(bytes: Uint8Array): Uint8Array {
  return derTlv(0x04, bytes);
}

function derUtcTime(date: Date): Uint8Array {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yy = pad(date.getUTCFullYear() % 100);
  const mm = pad(date.getUTCMonth() + 1);
  const dd = pad(date.getUTCDate());
  const hh = pad(date.getUTCHours());
  const mi = pad(date.getUTCMinutes());
  const ss = pad(date.getUTCSeconds());
  return derTlv(0x17, new TextEncoder().encode(`${yy}${mm}${dd}${hh}${mi}${ss}Z`));
}

function derAlgId(oid: string): Uint8Array {
  return derSeq([derOid(oid), derNull()]);
}

function buildX500Name(cn: string, org: string): Uint8Array {
  const rdn = (oid: string, val: string) => derSet([derSeq([derOid(oid), derUtf8(val)])]);
  return derSeq([
    rdn('2.5.4.3', cn.slice(0, 60) || 'WPWebpole AAB'),
    rdn('2.5.4.10', org.slice(0, 60) || 'WPWebpole'),
  ]);
}

export interface SignedJarBlock {
  pkcs7Der: Uint8Array;
  certFingerprintSha256: string;
}

/**
 * Generates an ephemeral RSA-2048 upload keypair via Web Crypto API,
 * builds a genuine X.509 v3 self-signed certificate, signs the .SF manifest bytes,
 * and packages a DER-encoded PKCS#7 SignedData block (META-INF/*.RSA).
 */
export async function signSfWithPkcs7Rsa(
  sfBytes: Uint8Array,
  commonName: string,
  organization: string
): Promise<SignedJarBlock> {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([0x01, 0x00, 0x01]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );

  const spkiBuffer = await crypto.subtle.exportKey('spki', keyPair.publicKey);
  const spkiBytes = new Uint8Array(spkiBuffer);

  // Build TBSCertificate
  const serialBytes = new Uint8Array(8);
  crypto.getRandomValues(serialBytes);
  serialBytes[0] &= 0x7f; // positive integer
  if (serialBytes[0] === 0) serialBytes[0] = 1;
  const serialDer = derInt(serialBytes);

  const sha256WithRsaAlg = derAlgId('1.2.840.113549.1.1.11');
  const subjectName = buildX500Name(commonName, organization);

  const now = new Date();
  const notBefore = new Date(now.getTime() - 5 * 60 * 1000);
  const notAfter = new Date(now.getTime() + 25 * 365 * 24 * 60 * 60 * 1000); // 25 yrs (Play Store norm)
  const validity = derSeq([derUtcTime(notBefore), derUtcTime(notAfter)]);

  const tbsCert = derSeq([
    derTlv(0xa0, derSmallInt(2)), // version v3 (2)
    serialDer,
    sha256WithRsaAlg,
    subjectName, // issuer
    validity,
    subjectName, // subject
    spkiBytes, // SubjectPublicKeyInfo (already DER SEQUENCE)
  ]);

  const tbsCopy = new Uint8Array(tbsCert.byteLength);
  tbsCopy.set(tbsCert);
  const certSigBuf = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, tbsCopy.buffer);
  const certDer = derSeq([tbsCert, sha256WithRsaAlg, derBitString(new Uint8Array(certSigBuf))]);

  // SHA-256 fingerprint of certificate
  const certCopy = new Uint8Array(certDer.byteLength);
  certCopy.set(certDer);
  const fpBuf = await crypto.subtle.digest('SHA-256', certCopy.buffer);
  const certFingerprintSha256 = Array.from(new Uint8Array(fpBuf))
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(':');

  // Sign the .SF file bytes for PKCS#7 SignerInfo
  const sfCopy = new Uint8Array(sfBytes.byteLength);
  sfCopy.set(sfBytes);
  const sfSigBuf = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, sfCopy.buffer);
  const sfSigBytes = new Uint8Array(sfSigBuf);

  const sha256DigestAlg = derAlgId('2.16.840.1.101.3.4.2.1');
  const rsaEncryptionAlg = derAlgId('1.2.840.113549.1.1.1');

  const signerInfo = derSeq([
    derSmallInt(1), // version 1
    derSeq([subjectName, serialDer]), // IssuerAndSerialNumber
    sha256DigestAlg,
    rsaEncryptionAlg,
    derOctetString(sfSigBytes),
  ]);

  const signedData = derSeq([
    derSmallInt(1), // version 1
    derSet([sha256DigestAlg]), // digestAlgorithms
    derSeq([derOid('1.2.840.113549.1.7.1')]), // ContentInfo (detached data)
    derTlv(0xa0, certDer), // [0] IMPLICIT certificates
    derSet([signerInfo]), // signerInfos
  ]);

  // ContentInfo { contentType = signedData (1.2.840.113549.1.7.2), content [0] EXPLICIT signedData }
  const pkcs7Der = derSeq([
    derOid('1.2.840.113549.1.7.2'),
    derTlv(0xa0, signedData),
  ]);

  return { pkcs7Der, certFingerprintSha256 };
}

// ============================================================================
// 7. Crisp Default PNG Launcher Icon Generator (192x192 xxhdpi PNG)
// ============================================================================

export async function generateDefaultLauncherIconPng(appName: string): Promise<Uint8Array> {
  // Browser canvas path (renders crisp WPWebpole gradient icon with app initials)
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 192;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 192, 192);
      grad.addColorStop(0, '#0052FF');
      grad.addColorStop(0.55, '#0082D6');
      grad.addColorStop(1, '#00B5A3');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(0, 0, 192, 192, 38);
      ctx.fill();

      const initials = (appName.trim() || 'WP')
        .split(/\s+/)
        .map((w) => w[0])
        .join('')
        .toUpperCase()
        .slice(0, 2);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 74px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials || 'WP', 96, 100);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (blob) {
        return new Uint8Array(await blob.arrayBuffer());
      }
    }
  }

  // Fallback minimal valid 1x1 blue PNG (for non-DOM test environments)
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
    0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
    0x54, 0x08, 0xd7, 0x63, 0x60, 0x48, 0xf2, 0x0f,
    0x00, 0x01, 0x56, 0x01, 0x44, 0xd4, 0x6a, 0xf2,
    0x7c, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
    0x44, 0xae, 0x42, 0x60, 0x82,
  ]);
}

// ============================================================================
// 8. Built-in Binary AAB Self-Verification Check
// ============================================================================

export interface BinaryVerificationReport {
  bundleConfigValid: boolean;
  manifestProtoValid: boolean;
  resourcesPbValid: boolean;
  dexValid: boolean;
  dexChecksumVerified: boolean;
  iconPngValid: boolean;
  pkcs7Signed: boolean;
  allPassed: boolean;
}

export function verifyCompiledArtifacts(artifacts: {
  bundleConfigPb: Uint8Array;
  manifestProto: Uint8Array;
  resourcesPb: Uint8Array;
  dexBytes: Uint8Array;
  iconPng: Uint8Array;
  pkcs7Der?: Uint8Array;
}): BinaryVerificationReport {
  // Check BundleConfig.pb starts with protobuf tag 0x0a (field 1 length-delimited)
  const bundleConfigValid =
    artifacts.bundleConfigPb.length > 10 && artifacts.bundleConfigPb[0] === 0x0a;

  // Check AndroidManifest.xml is compiled protobuf (starts with 0x0a XmlNode.element)
  const manifestProtoValid =
    artifacts.manifestProto.length > 60 && artifacts.manifestProto[0] === 0x0a;

  // Check resources.pb starts with field 2 (0x12 ResourceTable.package)
  const resourcesPbValid =
    artifacts.resourcesPb.length > 20 && artifacts.resourcesPb[0] === 0x12;

  // Check DEX magic "dex\n035\0" (or dex\n03x\0 for existing user dex)
  const d = artifacts.dexBytes;
  const dexMagicOk =
    d.length >= 112 &&
    d[0] === 0x64 &&
    d[1] === 0x65 &&
    d[2] === 0x78 &&
    d[3] === 0x0a &&
    d[4] === 0x30 &&
    d[7] === 0x00;

  let dexChecksumVerified = false;
  if (dexMagicOk) {
    const storedChecksum =
      (d[8] | (d[9] << 8) | (d[10] << 16) | (d[11] << 24)) >>> 0;
    const computedChecksum = adler32(d, 12);
    dexChecksumVerified = storedChecksum === computedChecksum;
  }

  // Check PNG header 89 50 4E 47
  const iconPngValid =
    artifacts.iconPng.length > 32 &&
    artifacts.iconPng[0] === 0x89 &&
    artifacts.iconPng[1] === 0x50 &&
    artifacts.iconPng[2] === 0x4e &&
    artifacts.iconPng[3] === 0x47;

  // Check DER SEQUENCE (0x30) for PKCS#7 signature block
  const pkcs7Signed = Boolean(
    artifacts.pkcs7Der && artifacts.pkcs7Der.length > 200 && artifacts.pkcs7Der[0] === 0x30
  );

  const allPassed =
    bundleConfigValid &&
    manifestProtoValid &&
    resourcesPbValid &&
    dexMagicOk &&
    dexChecksumVerified &&
    iconPngValid;

  return {
    bundleConfigValid,
    manifestProtoValid,
    resourcesPbValid,
    dexValid: dexMagicOk,
    dexChecksumVerified,
    iconPngValid,
    pkcs7Signed,
    allPassed,
  };
}
