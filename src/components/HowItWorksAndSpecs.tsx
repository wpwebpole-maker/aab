export function HowItWorksSection() {
  const steps = [
    {
      index: '01.',
      title: 'Upload Your Application ZIP',
      description:
        'Drop any application .zip archive straight into the converter — no login or account setup needed. WPWebpole validates the archive, strips OS junk files, and identifies your project layout.',
      detail: 'Works with Android Studio, HTML5/PWA, React, Capacitor, and Cordova ZIPs.',
    },
    {
      index: '02.',
      title: 'Configure Bundle Identity & Splits',
      description:
        'Review auto-detected metadata or edit Application Name, Package ID, Version Code, and SDK targets. Enable ABI, screen density, and language split rules before compiling.',
      detail: 'Preview every source file mapped into base/assets, base/res, and base/dex.',
    },
    {
      index: '03.',
      title: 'Generate & Download Your .AAB',
      description:
        'WPWebpole compiles BundleConfig.pb, writes AndroidManifest.xml and SHA-256 digests, and packages your .aab file. New users get their first 2 ZIP downloads free — ₹100 per ZIP after that.',
      detail: 'Includes full SHA-256 verification and Google Play Console signing commands.',
    },
  ];

  return (
    <section
      id="how-it-works"
      className="py-18 md:py-22 bg-[#0B1220] text-slate-100 border-b border-slate-800"
    >
      <div className="max-w-[1200px] mx-auto px-5 sm:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12">
          <div className="lg:col-span-4 space-y-4">
            <p className="text-sm font-semibold text-[#2DD4BF] tracking-wide">How It Works</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
              Three clean steps from ZIP to Android App Bundle.
            </h2>
            <p className="text-sm sm:text-[15px] leading-relaxed text-slate-300 tracking-[0.01em]">
              Everything runs locally inside your browser. Your first 2 ZIP conversions are free
              with no login required, followed by ₹100 per ZIP download.
            </p>
          </div>

          <div className="lg:col-span-8 divide-y divide-slate-800 border-t border-b border-slate-800 lg:border-t-0 lg:border-b-0">
            {steps.map((step, idx) => (
              <div
                key={step.index}
                className={`grid grid-cols-1 sm:grid-cols-12 gap-3 sm:gap-6 ${
                  idx === 0
                    ? 'pb-8 pt-8 lg:pt-0'
                    : idx === steps.length - 1
                    ? 'pt-8 pb-8 lg:pb-0'
                    : 'py-8'
                }`}
              >
                <div className="sm:col-span-2 font-mono text-base font-semibold text-[#38BDF8] tabular-nums pt-0.5">
                  {step.index}
                </div>
                <div className="sm:col-span-10 space-y-2">
                  <h3 className="text-lg font-semibold text-white tracking-[0.01em]">
                    {step.title}
                  </h3>
                  <p className="text-[15px] leading-relaxed text-slate-300 tracking-[0.01em]">
                    {step.description}
                  </p>
                  <p className="text-xs font-medium text-slate-400 pt-1">{step.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function SpecificationsSection() {
  const supportedSources = [
    {
      name: 'Android Studio & Gradle ZIPs',
      mapping: 'src/main/res → base/res · .dex → base/dex · .so → base/lib',
      note: 'Extracts applicationId, versionCode, and SDK targets from build.gradle automatically.',
    },
    {
      name: 'HTML5, React, Vite & WordPress PWA ZIPs',
      mapping: 'dist / build / root web files → base/assets/www/',
      note: 'Reads package.json and manifest.json to prefill app name and version details.',
    },
    {
      name: 'Cordova & Capacitor Hybrid ZIPs',
      mapping: 'www/ assets & native resources → base/assets/ & base/res/',
      note: 'Recognizes capacitor.config and config.xml layouts cleanly.',
    },
    {
      name: 'Compiled Archive ZIPs',
      mapping: 'Preserves existing classes.dex, native ABI libraries, and drawables',
      note: 'Filters macOS and Windows archive clutter automatically.',
    },
  ];

  const bundleAnatomy = [
    {
      entry: 'BundleConfig.pb',
      role: 'Protocol Buffer binary storing bundletool version, compression globs, and ABI / density / language split toggles.',
    },
    {
      entry: 'base/manifest/AndroidManifest.xml',
      role: 'Structured application manifest declaring your package ID, version code, version name, SDK levels, and launcher activity.',
    },
    {
      entry: 'base/resources.pb',
      role: 'Compiled resource table header registering application package ID 0x7f.',
    },
    {
      entry: 'base/assets/ & base/res/',
      role: 'All mapped web assets, scripts, stylesheets, drawables, and strings packaged under the primary base module.',
    },
    {
      entry: 'META-INF/MANIFEST.MF',
      role: 'Cryptographic SHA-256 Base64 digest table generated via Web Crypto API for every packaged file inside the .aab.',
    },
  ];

  return (
    <section id="specifications" className="py-18 md:py-22 border-t border-slate-200 bg-white">
      <div className="max-w-[1200px] mx-auto px-5 sm:px-8 space-y-14">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <p className="text-sm font-semibold text-[#0052FF]">Technical Specifications</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
              Inside every WPWebpole AAB package.
            </h2>
            <p className="text-[15px] leading-relaxed text-slate-600">
              Standard Android App Bundle module structure with transparent pricing — first 2 ZIP
              files free for new users, then ₹100 per ZIP file download.
            </p>
          </div>

          <div className="flex items-center gap-6 text-sm border-t lg:border-t-0 pt-4 lg:pt-0 border-slate-200 shrink-0">
            <div>
              <div className="text-xs text-slate-500">New Users</div>
              <div className="font-bold text-slate-950 tabular-nums">2 Free ZIPs</div>
            </div>
            <div className="h-8 w-px bg-slate-200" />
            <div>
              <div className="text-xs text-slate-500">Standard Rate</div>
              <div className="font-bold wp-text-gradient tabular-nums">₹100 / ZIP</div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12">
          {/* Left 7 cols: Bundle Anatomy Table */}
          <div className="lg:col-span-7 space-y-4">
            <h3 className="text-base font-semibold text-slate-950">Generated AAB Structure</h3>
            <div className="border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-200">
              {bundleAnatomy.map((item) => (
                <div
                  key={item.entry}
                  className="p-4 sm:px-5 bg-white hover:bg-slate-50/80 transition-colors"
                >
                  <div className="font-mono text-xs sm:text-[13px] font-semibold text-slate-900">
                    {item.entry}
                  </div>
                  <p className="mt-1 text-sm text-slate-600 leading-relaxed">{item.role}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Right 5 cols: Supported ZIP Sources + Release Note */}
          <div className="lg:col-span-5 space-y-6">
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-950">Supported Input Archives</h3>
              <div className="divide-y divide-slate-200 border-t border-b border-slate-200">
                {supportedSources.map((src) => (
                  <div key={src.name} className="py-4 space-y-1">
                    <div className="text-sm font-semibold text-slate-900">{src.name}</div>
                    <div className="font-mono text-xs text-[#0082D6]">{src.mapping}</div>
                    <p className="text-xs text-slate-600 leading-relaxed">{src.note}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200 p-5 space-y-2">
              <div className="text-sm font-semibold text-slate-900">
                Google Play Console Signing Note
              </div>
              <p className="text-xs sm:text-[13px] leading-relaxed text-slate-600">
                WPWebpole AAB packages your bundle locally so your source code and private signing
                keys stay private. Sign the downloaded{' '}
                <code className="font-mono text-slate-900">.aab</code> with your Google Play upload
                keystore via <code className="font-mono text-slate-900">jarsigner</code> or Android
                Studio before release.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
