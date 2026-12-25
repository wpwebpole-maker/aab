import { useState } from 'react';
import { ArrowDown, ArrowRight, FileArchive, Layers, PackageCheck } from 'lucide-react';

interface HeroIntroProps {
  onStartConverting: () => void;
  onTrySampleZip: () => void;
  isLoadingSample: boolean;
}

type PreviewPreset = 'web' | 'android' | 'hybrid';

const PREVIEW_PRESETS: Record<
  PreviewPreset,
  {
    label: string;
    zipName: string;
    sourceFiles: string;
    outputEntries: Array<{ path: string; type: string; highlight?: boolean }>;
  }
> = {
  web: {
    label: 'Web / PWA',
    zipName: 'storefront-web-app.zip',
    sourceFiles: 'index.html · assets/app.js · styles.css · manifest.json',
    outputEntries: [
      { path: 'BundleConfig.pb', type: 'protobuf', highlight: true },
      { path: 'base/manifest/AndroidManifest.xml', type: 'manifest' },
      { path: 'base/resources.pb', type: 'table' },
      { path: 'base/assets/www/index.html', type: 'web app' },
      { path: 'META-INF/MANIFEST.MF', type: 'sha-256', highlight: true },
    ],
  },
  android: {
    label: 'Android ZIP',
    zipName: 'myapp-android-src.zip',
    sourceFiles: 'build.gradle · src/main/res/ · AndroidManifest.xml · classes.dex',
    outputEntries: [
      { path: 'BundleConfig.pb', type: 'protobuf', highlight: true },
      { path: 'base/manifest/AndroidManifest.xml', type: 'manifest' },
      { path: 'base/dex/classes.dex', type: 'bytecode' },
      { path: 'base/res/drawable/ic_launcher.xml', type: 'resource' },
      { path: 'META-INF/MANIFEST.MF', type: 'sha-256', highlight: true },
    ],
  },
  hybrid: {
    label: 'Hybrid App',
    zipName: 'capacitor-release.zip',
    sourceFiles: 'capacitor.config.json · www/ · res/ · lib/arm64-v8a/',
    outputEntries: [
      { path: 'BundleConfig.pb', type: 'protobuf', highlight: true },
      { path: 'base/manifest/AndroidManifest.xml', type: 'manifest' },
      { path: 'base/assets/www/bundle.js', type: 'hybrid' },
      { path: 'base/lib/arm64-v8a/libapp.so', type: 'native' },
      { path: 'META-INF/MANIFEST.MF', type: 'sha-256', highlight: true },
    ],
  },
};

export function HeroIntro({
  onStartConverting,
  onTrySampleZip,
  isLoadingSample,
}: HeroIntroProps) {
  const [preset, setPreset] = useState<PreviewPreset>('web');
  const active = PREVIEW_PRESETS[preset];

  return (
    <section
      id="overview"
      className="bg-hero-atmosphere pt-14 pb-14 md:pt-20 md:pb-18 border-b border-slate-200"
    >
      <div className="max-w-[1200px] mx-auto px-5 sm:px-8">
        {/* Asymmetric 2-column Hero Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          {/* Left Column: Value Proposition & Primary Action */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-8">
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-3">
                <img
                  src="/assets/wpwebpole-full-logo.png"
                  alt="WPWebpole"
                  referrerPolicy="no-referrer"
                  className="h-6 w-auto object-contain select-none"
                />
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <p className="text-sm font-medium text-slate-600">
                  No Login Required · Browser-Local Packaging
                </p>
              </div>

              <h1 className="text-[clamp(2.45rem,4.3vw,3.85rem)] font-extrabold tracking-[-0.035em] leading-[1.06] text-slate-950 max-w-2xl">
                Turn any application ZIP into an{' '}
                <span className="wp-text-gradient">Android App Bundle.</span>
              </h1>

              <p className="text-base sm:text-[17px] leading-[1.68] text-slate-600 max-w-[58ch]">
                Bring your Android Studio, Capacitor, Cordova, or HTML5 web app ZIP. WPWebpole
                unpacks and maps your assets into the standard{' '}
                <code className="font-mono text-[14px] text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded">
                  base/
                </code>{' '}
                module, encodes binary{' '}
                <code className="font-mono text-[14px] text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded">
                  BundleConfig.pb
                </code>
                , hashes every entry with SHA-256, and generates your ready-to-download{' '}
                <code className="font-mono text-[14px] text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded">
                  .aab
                </code>{' '}
                file directly in your browser.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                type="button"
                onClick={onStartConverting}
                className="inline-flex items-center gap-2.5 px-6 py-3.5 text-sm sm:text-[15px] font-semibold text-white wp-gradient wp-gradient-hover active:scale-[0.98] rounded-xl shadow-[0_10px_28px_-10px_rgba(0,82,255,0.5)] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0052FF]"
              >
                <span>Upload Application ZIP</span>
                <ArrowDown className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={isLoadingSample}
                onClick={onTrySampleZip}
                className="inline-flex items-center gap-2 px-5 py-3.5 text-sm sm:text-[15px] font-semibold text-slate-800 hover:text-slate-950 bg-white border border-slate-300 hover:border-slate-400 hover:bg-slate-50 rounded-xl transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <span>{isLoadingSample ? 'Preparing Sample...' : 'Try with Sample ZIP'}</span>
                <ArrowRight className="w-4 h-4 text-[#0082D6]" />
              </button>
            </div>
          </div>

          {/* Right Column: Obsidian Interactive Bundle Architecture Preview */}
          <div className="lg:col-span-5 flex flex-col">
            <div className="h-full rounded-2xl bg-[#0B1220] text-slate-100 border border-slate-800 shadow-[0_24px_60px_-24px_rgba(11,18,32,0.45)] overflow-hidden flex flex-col">
              {/* Signature WPWebpole gradient hairline top bar */}
              <div className="h-1 w-full wp-gradient" />

              <div className="p-6 flex-1 flex flex-col justify-between gap-5">
                {/* Interactive Project Type Switcher */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-200 tracking-wide">
                    <Layers className="w-4 h-4 text-[#00B5A3]" />
                    <span>Packaging Blueprint</span>
                  </div>

                  <div className="inline-flex items-center gap-1 p-0.5 bg-slate-900 border border-slate-800 rounded-lg">
                    {(Object.keys(PREVIEW_PRESETS) as PreviewPreset[]).map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setPreset(key)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          preset === key
                            ? 'bg-[#0052FF] text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {PREVIEW_PRESETS[key].label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Source -> Output Transformation Diagram */}
                <div className="space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 w-8 h-8 rounded-lg bg-slate-900 border border-slate-700/80 flex items-center justify-center shrink-0 text-slate-300">
                      <FileArchive className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-slate-400">Input Archive</div>
                      <div className="font-mono text-sm font-medium text-white truncate">
                        {active.zipName}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-400 leading-relaxed">
                        {active.sourceFiles}
                      </div>
                    </div>
                  </div>

                  {/* Connector */}
                  <div className="pl-4 flex items-center gap-3">
                    <div className="w-0.5 h-6 wp-gradient rounded-full" />
                    <span className="text-xs font-medium text-[#38BDF8]">
                      Inspect · Protobuf Encode · SHA-256 Digest
                    </span>
                  </div>

                  {/* Output AAB Tree */}
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 w-8 h-8 rounded-lg wp-gradient flex items-center justify-center shrink-0 text-white">
                      <PackageCheck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-slate-400">
                        Generated .AAB Layout
                      </div>
                      <div className="mt-2 font-mono text-xs bg-slate-900/90 border border-slate-800 rounded-xl p-3.5 space-y-2">
                        {active.outputEntries.map((item) => (
                          <div
                            key={item.path}
                            className="flex items-center justify-between gap-3"
                          >
                            <span
                              className={
                                item.highlight
                                  ? 'text-[#2DD4BF] font-medium truncate'
                                  : 'text-slate-200 truncate'
                              }
                            >
                              {item.path}
                            </span>
                            <span className="text-[11px] text-slate-500 shrink-0">
                              {item.type}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
                  <span>Instant browser build</span>
                  <span className="font-mono text-slate-200">.zip → .aab</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column Key Capabilities Strip */}
        <div className="mt-14 pt-8 border-t border-slate-200/90 grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
          <div>
            <div className="text-xl sm:text-2xl font-bold wp-text-gradient tabular-nums">
              100% Local
            </div>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Your source ZIP never leaves your browser during packaging.
            </p>
          </div>
          <div>
            <div className="text-xl sm:text-2xl font-bold text-slate-950 tabular-nums">
              BundleConfig.pb
            </div>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Binary protobuf config for ABI, density, and language splits.
            </p>
          </div>
          <div>
            <div className="text-xl sm:text-2xl font-bold text-slate-950 tabular-nums">
              SHA-256
            </div>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Cryptographic manifest digest computed for every file inside.
            </p>
          </div>
          <div>
            <div className="text-xl sm:text-2xl font-bold text-slate-950 tabular-nums">
              API 21 – 35
            </div>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Flexible Min SDK and Target SDK configuration before export.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
