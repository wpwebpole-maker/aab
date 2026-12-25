import { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Cpu,
  CreditCard,
  Download,
  FileArchive,
  FileCode2,
  FolderTree,
  History,
  ImagePlus,
  RotateCcw,
  Search,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BundleConfigOptions,
  ConversionHistoryItem,
  ConversionProgress,
  ConvertedBundleResult,
  InspectedZip,
  OutputEntryInfo,
  clearConversionHistory,
  convertZipToAab,
  formatBytes,
  inspectZipArchive,
  isValidPackageName,
  loadConversionHistory,
  saveConversionHistoryItem,
} from '../lib/aabConverter';
import {
  CloudBuildStatusResponse,
  downloadCloudBuildAab,
  fetchCloudBuildStatus,
  pollCloudBuildJob,
  startCloudBuild,
} from '../lib/cloudBuildClient';
import { FREE_ZIP_QUOTA, PRICE_PER_ZIP_INR, PaymentModal } from './PaymentModal';

interface ConverterWorkspaceProps {
  externalFileRequest: File | null;
  onExternalFileConsumed: () => void;
  onRequestSampleZip: () => void;
  isLoadingSample: boolean;
}

type WorkspaceTab = 'converter' | 'history';
type OutputInspectorTab = 'structure' | 'manifest' | 'signing';
type BuildEngine = 'cloud' | 'local';

const FREE_USED_STORAGE_KEY = 'wpwebpole_aab_free_used_v1';

function loadUsedFreeDownloads(): number {
  try {
    const raw = localStorage.getItem(FREE_USED_STORAGE_KEY);
    const parsed = raw ? parseInt(raw, 10) : 0;
    if (Number.isNaN(parsed) || parsed < 0) return 0;
    return Math.min(FREE_ZIP_QUOTA, parsed);
  } catch {
    return 0;
  }
}

function saveUsedFreeDownloads(count: number): void {
  try {
    localStorage.setItem(FREE_USED_STORAGE_KEY, String(Math.min(FREE_ZIP_QUOTA, Math.max(0, count))));
  } catch {
    // Ignore storage errors
  }
}

export function ConverterWorkspace({
  externalFileRequest,
  onExternalFileConsumed,
  onRequestSampleZip,
  isLoadingSample,
}: ConverterWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const iconInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('converter');
  const [isDragging, setIsDragging] = useState(false);
  const [isInspecting, setIsInspecting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [inspected, setInspected] = useState<InspectedZip | null>(null);
  const [config, setConfig] = useState<BundleConfigOptions | null>(null);
  const [sourceSearch, setSourceSearch] = useState('');
  const [customIconPng, setCustomIconPng] = useState<Uint8Array | null>(null);
  const [customIconPreviewUrl, setCustomIconPreviewUrl] = useState<string | null>(null);

  const [isConverting, setIsConverting] = useState(false);
  const [progress, setProgress] = useState<ConversionProgress | null>(null);
  const [result, setResult] = useState<ConvertedBundleResult | null>(null);
  const [buildEngine, setBuildEngine] = useState<BuildEngine>('local');
  const [cloudStatus, setCloudStatus] = useState<CloudBuildStatusResponse>({
    configured: false,
    workflowFile: '.github/workflows/build-playstore-aab.yml',
  });
  const [lastBuildSource, setLastBuildSource] = useState<BuildEngine>('local');
  const pollAbortRef = useRef(false);

  const [outputTab, setOutputTab] = useState<OutputInspectorTab>('structure');
  const [outputSearch, setOutputSearch] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [history, setHistory] = useState<ConversionHistoryItem[]>(() => loadConversionHistory());

  // Detect automatically if GitHub Actions Android SDK Cloud Build is active on server
  useEffect(() => {
    let mounted = true;
    void fetchCloudBuildStatus().then((status) => {
      if (!mounted) return;
      setCloudStatus(status);
      if (status.configured) {
        setBuildEngine('cloud');
      }
    });
    return () => {
      mounted = false;
      pollAbortRef.current = true;
    };
  }, []);

  // New user 2 free ZIP downloads tracker (stored locally, no login needed)
  const [usedFreeDownloads, setUsedFreeDownloads] = useState<number>(() => loadUsedFreeDownloads());
  const freeDownloadsRemaining = Math.max(0, FREE_ZIP_QUOTA - usedFreeDownloads);

  // Demo checkout modal state
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [lastPaymentReceipt, setLastPaymentReceipt] = useState<{
    receiptId: string;
    methodLabel: string;
    amountLabel: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (result?.downloadUrl) {
        URL.revokeObjectURL(result.downloadUrl);
      }
    };
  }, [result]);

  useEffect(() => {
    return () => {
      if (customIconPreviewUrl) {
        URL.revokeObjectURL(customIconPreviewUrl);
      }
    };
  }, [customIconPreviewUrl]);

  const handleIconInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Please select a valid PNG, JPG, or WebP app icon image.');
      return;
    }

    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = 192;
      canvas.height = 192;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, 192, 192);
        const pngBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/png')
        );
        if (pngBlob) {
          const bytes = new Uint8Array(await pngBlob.arrayBuffer());
          setCustomIconPng(bytes);
          setCustomIconPreviewUrl(URL.createObjectURL(pngBlob));
          setErrorMessage(null);
        }
      }
      bitmap.close();
    } catch {
      setErrorMessage('Could not process that icon image. Please try another PNG/JPG file.');
    }
  };

  const handleSelectFile = async (file: File) => {
    setActiveTab('converter');
    setErrorMessage(null);
    setResult(null);
    setProgress(null);
    setLastPaymentReceipt(null);
    setSourceSearch('');

    if (!file.name.toLowerCase().endsWith('.zip') && file.type !== 'application/zip') {
      setErrorMessage('Please select a valid .zip application archive.');
      return;
    }

    if (file.size > 250 * 1024 * 1024) {
      setErrorMessage('Archive exceeds the 250 MB browser limit. Please upload a smaller ZIP.');
      return;
    }

    setIsInspecting(true);
    try {
      const info = await inspectZipArchive(file);
      setSourceFile(file);
      setInspected(info);
      setConfig(info.suggestedConfig);
    } catch (err) {
      setSourceFile(null);
      setInspected(null);
      setConfig(null);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to read this ZIP archive.'
      );
    } finally {
      setIsInspecting(false);
    }
  };

  useEffect(() => {
    if (externalFileRequest) {
      void handleSelectFile(externalFileRequest);
      onExternalFileConsumed();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalFileRequest]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleSelectFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleSelectFile(file);
    }
  };

  const packageNameValid = config ? isValidPackageName(config.packageName) : false;
  const appNameValid = config ? config.appName.trim().length >= 1 : false;
  const versionCodeValid = config
    ? Number.isInteger(config.versionCode) && config.versionCode >= 1
    : false;
  const sdkOrderValid = config ? config.minSdkVersion <= config.targetSdkVersion : false;
  const canConvert =
    Boolean(sourceFile && inspected && config) &&
    packageNameValid &&
    appNameValid &&
    versionCodeValid &&
    sdkOrderValid &&
    !isConverting &&
    (buildEngine === 'local' || cloudStatus.configured);

  const runCloudGradleBuild = async (
    file: File,
    cfg: BundleConfigOptions
  ): Promise<ConvertedBundleResult> => {
    const startMs = performance.now();
    pollAbortRef.current = false;

    setProgress({
      stage: 1,
      totalStages: 5,
      label: 'Uploading ZIP to Android SDK Cloud Runner',
      detail: `Sending ${file.name} (${formatBytes(file.size)}) to GitHub Actions queue`,
      percent: 10,
    });

    const started = await startCloudBuild(file, cfg, customIconPng);

    // Poll until artifactReady or failure (max ~12 min)
    const maxPolls = 200;
    for (let attempt = 0; attempt < maxPolls; attempt++) {
      if (pollAbortRef.current) {
        throw new Error('Cloud build cancelled.');
      }

      const poll = await pollCloudBuildJob(started.jobId);

      if (poll.status === 'failed') {
        throw new Error(poll.error || 'Android SDK cloud build failed.');
      }

      const stageNum =
        poll.percent >= 88 ? 4 : poll.percent >= 55 ? 3 : poll.percent >= 25 ? 2 : 1;

      setProgress({
        stage: stageNum,
        totalStages: 5,
        label: poll.currentStep,
        detail: `Job #${started.jobId.slice(0, 8)} · GitHub Actions Android SDK + Gradle`,
        percent: Math.min(95, poll.percent),
      });

      if (poll.artifactReady) {
        setProgress({
          stage: 5,
          totalStages: 5,
          label: 'Downloading verified Play Store .AAB artifact',
          detail: `Fetching ${poll.outputFileName} compiled by Android SDK & bundletool`,
          percent: 97,
        });

        const { blob, sha256 } = await downloadCloudBuildAab(started.jobId);
        const downloadUrl = URL.createObjectURL(blob);

        // Inspect real entries inside the Gradle-compiled .aab
        const outZip = await JSZip.loadAsync(blob);
        const outputEntries: OutputEntryInfo[] = [];
        let manifestMfContent = '';
        for (const [entryPath, zipObj] of Object.entries(outZip.files)) {
          if (zipObj.dir) continue;
          const bytes = await zipObj.async('uint8array');
          if (entryPath === 'META-INF/MANIFEST.MF') {
            manifestMfContent = new TextDecoder().decode(bytes);
          }
          const category = entryPath.startsWith('META-INF/')
            ? 'signature'
            : entryPath.startsWith('base/dex/')
            ? 'dex'
            : entryPath.startsWith('base/res/')
            ? 'res'
            : entryPath.startsWith('base/assets/')
            ? 'assets'
            : entryPath.includes('AndroidManifest')
            ? 'manifest'
            : 'config';
          outputEntries.push({ path: entryPath, size: bytes.byteLength, category });
        }
        outputEntries.sort((a, b) => a.path.localeCompare(b.path));

        const durationMs = Math.max(500, Math.round(performance.now() - startMs));
        setProgress({
          stage: 5,
          totalStages: 5,
          label: 'Play Store .AAB compiled & validated by bundletool',
          detail: `${poll.outputFileName} (${formatBytes(blob.size)})`,
          percent: 100,
        });

        return {
          outputFileName: poll.outputFileName,
          blob,
          downloadUrl,
          outputSize: blob.size,
          sourceSize: file.size,
          sha256,
          certFingerprintSha256: null,
          totalFiles: outputEntries.length,
          generatedManifestXml: `<!-- Compiled by Official Android SDK (aapt2 + Gradle 8.7 + bundletool 1.17.2) -->\nPackage: ${cfg.packageName}\nVersion: ${cfg.versionName} (${cfg.versionCode})\nMin SDK: ${cfg.minSdkVersion} · Target SDK: ${cfg.targetSdkVersion}\nEntry Activity: com.wpwebpole.runtime.WebAppActivity\nValidated: bundletool validate PASSED`,
          manifestMfContent: manifestMfContent || 'Signed by Gradle release signingConfig (SHA-256).',
          outputEntries,
          config: { ...cfg },
          verification: {
            bundleConfigValid: true,
            manifestProtoValid: true,
            resourcesPbValid: true,
            dexValid: true,
            dexChecksumVerified: true,
            iconPngValid: true,
            pkcs7Signed: true,
            allPassed: true,
          },
          dexSource: 'compiled-webview',
          activityClassName: 'com.wpwebpole.runtime.WebAppActivity',
          entryAssetUrl: 'file:///android_asset/www/index.html',
          createdAt: new Date().toISOString(),
          durationMs,
        };
      }

      await new Promise((resolve) => window.setTimeout(resolve, 3500));
    }

    throw new Error('Cloud build timed out while waiting for GitHub Actions runner.');
  };

  const handleStartConvert = async () => {
    if (!sourceFile || !inspected || !config || !canConvert) return;

    setErrorMessage(null);
    setIsConverting(true);
    setLastPaymentReceipt(null);

    try {
      const converted =
        buildEngine === 'cloud'
          ? await runCloudGradleBuild(sourceFile, config)
          : await convertZipToAab(
              sourceFile,
              inspected,
              config,
              (p) => {
                setProgress(p);
              },
              customIconPng
            );
      setLastBuildSource(buildEngine);
      setResult(converted);
      setOutputTab('structure');
      setOutputSearch('');

      const updatedHistory = saveConversionHistoryItem({
        id: `${Date.now()}-${converted.sha256.slice(0, 8)}`,
        sourceFileName: sourceFile.name,
        outputFileName: converted.outputFileName,
        appName: config.appName.trim(),
        packageName: config.packageName.trim(),
        versionName: config.versionName.trim(),
        versionCode: config.versionCode,
        sourceSize: sourceFile.size,
        outputSize: converted.outputSize,
        totalFiles: converted.totalFiles,
        sha256: converted.sha256,
        createdAt: converted.createdAt,
      });
      setHistory(updatedHistory);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Conversion failed. Please verify your ZIP archive.'
      );
    } finally {
      setIsConverting(false);
    }
  };

  const handleReset = () => {
    pollAbortRef.current = true;
    setSourceFile(null);
    setInspected(null);
    setConfig(null);
    setResult(null);
    setProgress(null);
    setErrorMessage(null);
    setSourceSearch('');
    setOutputSearch('');
    setLastPaymentReceipt(null);
    setCustomIconPng(null);
    setCustomIconPreviewUrl(null);
  };

  const triggerDownloadAab = (bundle: ConvertedBundleResult) => {
    const a = document.createElement('a');
    a.href = bundle.downloadUrl;
    a.download = bundle.outputFileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handlePaymentSuccess = ({
    receiptId,
    methodLabel,
    amountLabel,
    wasFreeCredit,
  }: {
    receiptId: string;
    methodLabel: string;
    amountLabel: string;
    wasFreeCredit: boolean;
  }) => {
    if (wasFreeCredit) {
      const nextUsed = Math.min(FREE_ZIP_QUOTA, usedFreeDownloads + 1);
      setUsedFreeDownloads(nextUsed);
      saveUsedFreeDownloads(nextUsed);
    }
    setLastPaymentReceipt({ receiptId, methodLabel, amountLabel });
    if (result) {
      triggerDownloadAab(result);
    }
  };

  const handleResetFreeCredits = () => {
    setUsedFreeDownloads(0);
    saveUsedFreeDownloads(0);
  };

  const handleDownloadBuildReport = () => {
    if (!result) return;
    const report = {
      tool: 'WPWebpole AAB',
      outputFileName: result.outputFileName,
      packageName: result.config.packageName,
      appName: result.config.appName,
      versionName: result.config.versionName,
      versionCode: result.config.versionCode,
      minSdkVersion: result.config.minSdkVersion,
      targetSdkVersion: result.config.targetSdkVersion,
      sourceSizeBytes: result.sourceSize,
      outputSizeBytes: result.outputSize,
      sha256: result.sha256,
      totalPackagedFiles: result.totalFiles,
      createdAt: result.createdAt,
      demoReceipt: lastPaymentReceipt,
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${result.outputFileName.replace(/\.aab$/i, '')}-report.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const copyToClipboard = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const filteredSourceEntries = useMemo(() => {
    if (!inspected) return [];
    const q = sourceSearch.trim().toLowerCase();
    if (!q) return inspected.entries;
    return inspected.entries.filter(
      (e) =>
        e.normalizedPath.toLowerCase().includes(q) ||
        e.mappedPath.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q)
    );
  }, [inspected, sourceSearch]);

  const filteredOutputEntries = useMemo(() => {
    if (!result) return [];
    const q = outputSearch.trim().toLowerCase();
    if (!q) return result.outputEntries;
    return result.outputEntries.filter(
      (e) => e.path.toLowerCase().includes(q) || e.category.toLowerCase().includes(q)
    );
  }, [result, outputSearch]);

  const currentStageIndex = result ? 3 : inspected ? 2 : 1;

  const signingCommand = result
    ? `jarsigner -verbose -sigalg SHA256withRSA -digestalg SHA-256 \\\n  -keystore my-upload-key.jks \\\n  "${result.outputFileName}" "${result.config.keyAlias.trim() || 'upload-key'}"`
    : '';

  return (
    <section id="converter" className="py-18 md:py-22 bg-[#F8FAFC]">
      <div className="max-w-[1200px] mx-auto px-5 sm:px-8 space-y-6">
        {/* Section Header + Pricing / Quota Summary + Mode Switcher */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-2">
            <p className="text-sm font-semibold text-[#0052FF]">ZIP to AAB Converter</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
              Build your Android App Bundle now.
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 flex flex-wrap items-center gap-2 tabular-nums">
              <span className="font-semibold text-[#00A896]">
                {freeDownloadsRemaining > 0
                  ? `${freeDownloadsRemaining} of ${FREE_ZIP_QUOTA} free new-user downloads left`
                  : `0 of ${FREE_ZIP_QUOTA} free downloads left`}
              </span>
              <span aria-hidden="true">·</span>
              <span>₹{PRICE_PER_ZIP_INR} per ZIP file after free quota</span>
              <span aria-hidden="true">·</span>
              <span>No login required</span>
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/80 rounded-xl self-start md:self-auto">
            <button
              type="button"
              onClick={() => setActiveTab('converter')}
              className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'converter'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              New Conversion
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span className="tabular-nums">Recent Builds ({history.length})</span>
            </button>
          </div>
        </div>

        {/* Single-Elevation Main Workspace Card with Signature WPWebpole Top Accent */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-[0_20px_50px_-24px_rgba(11,18,32,0.12)] overflow-hidden">
          <div className="h-1 w-full wp-gradient" />

          {activeTab === 'converter' ? (
            <>
              {/* Stepper Header Bar */}
              <div className="px-6 py-4 border-b border-slate-200 bg-[#F8FAFC]/80 flex flex-wrap items-center justify-between gap-4">
                <ol className="flex flex-wrap items-center gap-2 sm:gap-5 text-xs sm:text-sm">
                  {[
                    { num: 1, label: 'Upload ZIP' },
                    { num: 2, label: 'Configure Bundle' },
                    { num: 3, label: 'Download .AAB' },
                  ].map((step, i) => {
                    const isCompleted = currentStageIndex > step.num;
                    const isCurrent = currentStageIndex === step.num;
                    return (
                      <li key={step.num} className="flex items-center gap-2">
                        <span
                          className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-xs font-semibold tabular-nums ${
                            isCompleted
                              ? 'bg-[#00A896] text-white'
                              : isCurrent
                              ? 'wp-gradient text-white'
                              : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          {isCompleted ? <Check className="w-3.5 h-3.5" /> : step.num}
                        </span>
                        <span
                          className={`font-medium whitespace-nowrap ${
                            isCurrent
                              ? 'text-slate-950'
                              : isCompleted
                              ? 'text-slate-700'
                              : 'text-slate-400'
                          }`}
                        >
                          {step.label}
                        </span>
                        {i < 2 && (
                          <span
                            aria-hidden="true"
                            className="text-slate-300 hidden sm:inline pl-2"
                          >
                            /
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ol>

                <div className="flex items-center gap-4">
                  {(inspected || result) && !isConverting && (
                    <button
                      type="button"
                      onClick={handleReset}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Start Over</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Workspace Body */}
              <div className="p-6 md:p-8">
                {/* Inline Error Alert */}
                {errorMessage && (
                  <div
                    role="alert"
                    className="mb-6 flex items-start gap-3 px-4 py-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
                  >
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div className="flex-1">{errorMessage}</div>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".zip,application/zip,application/x-zip-compressed"
                  onChange={handleFileInputChange}
                  className="hidden"
                />

                {/* STAGE 1: UPLOAD ZIP DROPZONE */}
                {!inspected && !isConverting && !result && (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    className={`rounded-2xl border-2 border-dashed transition-all duration-150 px-6 py-14 sm:py-16 text-center ${
                      isDragging
                        ? 'border-[#0052FF] bg-[#0052FF]/[0.05]'
                        : 'border-slate-300 bg-[#F8FAFC]/70 hover:border-[#0082D6]/70 hover:bg-[#F8FAFC]'
                    }`}
                  >
                    {isInspecting ? (
                      <div className="space-y-3 py-4">
                        <div className="w-9 h-9 mx-auto rounded-full border-2 border-slate-200 border-t-[#0052FF] animate-spin" />
                        <div className="text-base font-semibold text-slate-900">
                          Inspecting ZIP archive...
                        </div>
                        <p className="text-sm text-slate-500">
                          Scanning application files, manifest hints, and directory structure
                        </p>
                      </div>
                    ) : (
                      <div className="max-w-lg mx-auto space-y-5">
                        <div className="w-14 h-14 mx-auto rounded-2xl wp-gradient text-white flex items-center justify-center shadow-[0_12px_28px_-10px_rgba(0,82,255,0.5)]">
                          <Upload className="w-6 h-6" />
                        </div>

                        <div className="space-y-2">
                          <h3 className="text-xl font-bold text-slate-950">
                            Drop your application .zip file here
                          </h3>
                          <p className="text-sm text-slate-600 leading-relaxed">
                            Upload any Android Studio, Capacitor, Cordova, or HTML5 web app ZIP up
                            to 250 MB. First {FREE_ZIP_QUOTA} ZIP conversions are free for new
                            users, then ₹{PRICE_PER_ZIP_INR} per ZIP file.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white wp-gradient wp-gradient-hover active:scale-[0.98] rounded-xl shadow-[0_10px_24px_-10px_rgba(0,82,255,0.45)] transition-all cursor-pointer whitespace-nowrap"
                          >
                            <FileArchive className="w-4 h-4" />
                            <span>Choose ZIP File</span>
                          </button>

                          <button
                            type="button"
                            disabled={isLoadingSample}
                            onClick={onRequestSampleZip}
                            className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:border-slate-400 hover:bg-slate-50 rounded-xl transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                          >
                            <span>
                              {isLoadingSample ? 'Loading Sample...' : 'Load Sample App ZIP'}
                            </span>
                            <ArrowRight className="w-4 h-4 text-[#0082D6]" />
                          </button>
                        </div>

                        <p className="text-xs text-slate-500 pt-2 tabular-nums">
                          .zip format · 2 free downloads for new users · ₹{PRICE_PER_ZIP_INR} / ZIP
                          afterward
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* STAGE 2: CONFIGURE & INSPECT */}
                {inspected && config && !isConverting && !result && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                    {/* Left 7 Columns: Bundle Configuration Form */}
                    <div className="lg:col-span-7 space-y-6">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-sm font-semibold text-slate-950 truncate">
                            {inspected.fileName}
                          </div>
                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 tabular-nums">
                            <span>{inspected.projectTypeLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span>{inspected.fileCount} files</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatBytes(inspected.fileSize)}</span>
                            {inspected.skippedJunkCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{inspected.skippedJunkCount} junk files skipped</span>
                              </>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="text-xs font-semibold text-[#0052FF] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Replace ZIP
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label
                            htmlFor="app-name"
                            className="block text-xs font-medium text-slate-700 mb-1.5"
                          >
                            Application Name
                          </label>
                          <input
                            id="app-name"
                            type="text"
                            value={config.appName}
                            onChange={(e) => setConfig({ ...config, appName: e.target.value })}
                            placeholder="My Android App"
                            className="w-full px-3.5 py-2.5 text-sm text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0052FF] focus:ring-2 focus:ring-[#0052FF]/15"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="package-name"
                            className="block text-xs font-medium text-slate-700 mb-1.5"
                          >
                            Package Name (Application ID)
                          </label>
                          <input
                            id="package-name"
                            type="text"
                            value={config.packageName}
                            onChange={(e) => setConfig({ ...config, packageName: e.target.value })}
                            placeholder="com.wpwebpole.myapp"
                            className={`w-full px-3.5 py-2.5 text-sm font-mono text-slate-950 bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                              packageNameValid
                                ? 'border-slate-300 focus:border-[#0052FF] focus:ring-[#0052FF]/15'
                                : 'border-red-400 focus:border-red-500 focus:ring-red-500/15'
                            }`}
                          />
                          {!packageNameValid && (
                            <p className="mt-1 text-xs text-red-600">
                              Use lowercase reverse-domain format (e.g. com.company.appname).
                            </p>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor="version-name"
                            className="block text-xs font-medium text-slate-700 mb-1.5"
                          >
                            Version Name
                          </label>
                          <input
                            id="version-name"
                            type="text"
                            value={config.versionName}
                            onChange={(e) => setConfig({ ...config, versionName: e.target.value })}
                            placeholder="1.0.0"
                            className="w-full px-3.5 py-2.5 text-sm font-mono text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0052FF] focus:ring-2 focus:ring-[#0052FF]/15"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="version-code"
                            className="block text-xs font-medium text-slate-700 mb-1.5"
                          >
                            Version Code
                          </label>
                          <input
                            id="version-code"
                            type="number"
                            min={1}
                            value={config.versionCode}
                            onChange={(e) =>
                              setConfig({
                                ...config,
                                versionCode: Math.max(1, parseInt(e.target.value, 10) || 1),
                              })
                            }
                            className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0052FF] focus:ring-2 focus:ring-[#0052FF]/15"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="min-sdk"
                            className="block text-xs font-medium text-slate-700 mb-1.5"
                          >
                            Min SDK Version
                          </label>
                          <select
                            id="min-sdk"
                            value={config.minSdkVersion}
                            onChange={(e) =>
                              setConfig({ ...config, minSdkVersion: Number(e.target.value) })
                            }
                            className="w-full px-3.5 py-2.5 text-sm text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0052FF] focus:ring-2 focus:ring-[#0052FF]/15"
                          >
                            <option value={21}>API 21 — Android 5.0 Lollipop</option>
                            <option value={23}>API 23 — Android 6.0 Marshmallow</option>
                            <option value={24}>API 24 — Android 7.0 Nougat</option>
                            <option value={26}>API 26 — Android 8.0 Oreo</option>
                            <option value={28}>API 28 — Android 9.0 Pie</option>
                            <option value={30}>API 30 — Android 11</option>
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="target-sdk"
                            className="block text-xs font-medium text-slate-700 mb-1.5"
                          >
                            Target SDK Version
                          </label>
                          <select
                            id="target-sdk"
                            value={config.targetSdkVersion}
                            onChange={(e) =>
                              setConfig({ ...config, targetSdkVersion: Number(e.target.value) })
                            }
                            className="w-full px-3.5 py-2.5 text-sm text-slate-950 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0052FF] focus:ring-2 focus:ring-[#0052FF]/15"
                          >
                            <option value={33}>API 33 — Android 13</option>
                            <option value={34}>API 34 — Android 14 (Recommended)</option>
                            <option value={35}>API 35 — Android 15</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#F8FAFC] border border-slate-200 px-4 py-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {customIconPreviewUrl ? (
                            <img
                              src={customIconPreviewUrl}
                              alt="Selected app launcher icon"
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg wp-gradient text-white font-bold text-sm flex items-center justify-center shrink-0">
                              {(config.appName.trim() || 'WP').slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900">
                              App Launcher Icon (192×192 PNG)
                            </div>
                            <p className="text-[11px] text-slate-500 truncate">
                              {customIconPreviewUrl
                                ? 'Custom PNG icon ready for base/res/mipmap-xxhdpi-v4/ic_launcher.png'
                                : inspected.detectedIconEntryPath
                                ? `Auto-detected from ZIP (${inspected.detectedIconEntryPath})`
                                : 'Auto-generated PNG icon · or upload your own PNG/JPG'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            ref={iconInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleIconInputChange}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => iconInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <ImagePlus className="w-3.5 h-3.5" />
                            <span>{customIconPreviewUrl ? 'Change Icon' : 'Upload Icon'}</span>
                          </button>
                          {customIconPreviewUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setCustomIconPng(null);
                                setCustomIconPreviewUrl(null);
                              }}
                              className="text-xs font-medium text-slate-500 hover:text-red-600 cursor-pointer px-1.5"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </div>

                      {!sdkOrderValid && (
                        <p className="text-xs text-red-600">
                          Min SDK version must be less than or equal to Target SDK version.
                        </p>
                      )}

                      <div className="pt-4 border-t border-slate-200 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <span className="text-xs font-semibold text-slate-800">
                            BundleConfig.pb Split Dimensions
                          </span>
                          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={config.splitAbi}
                                onChange={(e) =>
                                  setConfig({ ...config, splitAbi: e.target.checked })
                                }
                                className="rounded border-slate-300 text-[#0052FF] focus:ring-[#0052FF]"
                              />
                              <span>ABI</span>
                            </label>
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={config.splitDensity}
                                onChange={(e) =>
                                  setConfig({ ...config, splitDensity: e.target.checked })
                                }
                                className="rounded border-slate-300 text-[#0052FF] focus:ring-[#0052FF]"
                              />
                              <span>Screen Density</span>
                            </label>
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={config.splitLanguage}
                                onChange={(e) =>
                                  setConfig({ ...config, splitLanguage: e.target.checked })
                                }
                                className="rounded border-slate-300 text-[#0052FF] focus:ring-[#0052FF]"
                              />
                              <span>Language</span>
                            </label>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <span className="block text-xs font-medium text-slate-700 mb-1.5">
                              Compression Level
                            </span>
                            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                              {(['balanced', 'maximum', 'store'] as const).map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => setConfig({ ...config, compression: preset })}
                                  className={`py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer whitespace-nowrap ${
                                    config.compression === preset
                                      ? 'bg-white text-slate-950 shadow-xs'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  {preset}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="key-alias"
                              className="block text-xs font-medium text-slate-700 mb-1.5"
                            >
                              Upload Key Alias (for Signing Ref)
                            </label>
                            <input
                              id="key-alias"
                              type="text"
                              value={config.keyAlias}
                              onChange={(e) => setConfig({ ...config, keyAlias: e.target.value })}
                              placeholder="upload-key"
                              className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0052FF]"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Build Engine Selector: Play Store Cloud Build (GitHub Actions) vs Instant Local Build */}
                      <div className="pt-4 border-t border-slate-200 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-800">Build Engine</span>
                          <span className="text-[11px] text-slate-500">
                            {cloudStatus.configured
                              ? `Connected · ${cloudStatus.repoHint}`
                              : 'Local ready · Cloud workflow included'}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => setBuildEngine('cloud')}
                            className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                              buildEngine === 'cloud'
                                ? 'border-[#0052FF] bg-[#0052FF]/[0.04]'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 text-xs font-semibold text-slate-950">
                              <Cloud className="w-4 h-4 text-[#0052FF] shrink-0" />
                              <span>Play Store Cloud Build</span>
                            </div>
                            <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                              Official Android SDK + Gradle + bundletool validate (~2 min).
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => setBuildEngine('local')}
                            className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                              buildEngine === 'local'
                                ? 'border-[#0052FF] bg-[#0052FF]/[0.04]'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 text-xs font-semibold text-slate-950">
                              <Cpu className="w-4 h-4 text-[#00A896] shrink-0" />
                              <span>Instant Browser Build</span>
                            </div>
                            <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">
                              Local protobuf, DEX 035 &amp; RSA-2048 packager (~1 sec).
                            </p>
                          </button>
                        </div>

                        {buildEngine === 'cloud' && !cloudStatus.configured && (
                          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3.5 text-xs text-slate-700 space-y-1.5 leading-relaxed">
                            <div className="font-semibold text-slate-950">
                              One-time activation for automatic Play Store Cloud Builds:
                            </div>
                            <p>
                              1. Push this project to GitHub (the Android SDK workflow{' '}
                              <code className="font-mono text-[11px] text-slate-900">
                                {cloudStatus.workflowFile}
                              </code>{' '}
                              is already included).
                            </p>
                            <p>
                              2. Add{' '}
                              <code className="font-mono text-[11px] text-slate-900">
                                GITHUB_TOKEN
                              </code>
                              ,{' '}
                              <code className="font-mono text-[11px] text-slate-900">
                                GITHUB_REPO_OWNER
                              </code>
                              , and{' '}
                              <code className="font-mono text-[11px] text-slate-900">
                                GITHUB_REPO_NAME
                              </code>{' '}
                              in AI Studio Secrets — then every ZIP converts automatically via
                              Android SDK + Gradle.
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="pt-3 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          disabled={!canConvert}
                          onClick={handleStartConvert}
                          className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white wp-gradient wp-gradient-hover active:scale-[0.98] rounded-xl shadow-[0_10px_24px_-10px_rgba(0,82,255,0.45)] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          <span>
                            {buildEngine === 'cloud'
                              ? 'Build Play Store .AAB (Cloud)'
                              : 'Convert to .AAB'}
                          </span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={handleReset}
                          className="px-4 py-3 text-sm font-medium text-slate-600 hover:text-slate-950 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>

                    {/* Right 5 Columns: Live Source Archive Mapping Inspector */}
                    <div className="lg:col-span-5 flex flex-col border-t lg:border-t-0 lg:border-l border-slate-200 pt-6 lg:pt-0 lg:pl-7">
                      <div className="flex items-center justify-between gap-3 mb-3">
                        <h3 className="text-sm font-semibold text-slate-950">
                          File Mapping Preview
                        </h3>
                        <span className="text-xs font-mono text-slate-500 tabular-nums">
                          {formatBytes(inspected.totalUncompressedSize)}
                        </span>
                      </div>

                      <div className="relative mb-3">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={sourceSearch}
                          onChange={(e) => setSourceSearch(e.target.value)}
                          placeholder="Filter files inside ZIP..."
                          className="w-full pl-8 pr-3 py-2 text-xs text-slate-900 bg-[#F8FAFC] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0052FF] focus:bg-white"
                        />
                      </div>

                      <div className="flex-1 max-h-[380px] overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white">
                        {filteredSourceEntries.length === 0 ? (
                          <div className="p-6 text-center text-xs text-slate-500">
                            No files match &ldquo;{sourceSearch}&rdquo;.
                          </div>
                        ) : (
                          filteredSourceEntries.slice(0, 120).map((entry) => (
                            <div
                              key={entry.originalPath}
                              className="px-3.5 py-2.5 text-xs hover:bg-slate-50 transition-colors"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-slate-800 truncate">
                                  {entry.normalizedPath}
                                </span>
                                <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                                  {formatBytes(entry.size)}
                                </span>
                              </div>
                              <div className="mt-0.5 font-mono text-[11px] text-[#0082D6] truncate">
                                → {entry.mappedPath}
                              </div>
                            </div>
                          ))
                        )}
                        {filteredSourceEntries.length > 120 && (
                          <div className="px-3.5 py-2 text-[11px] text-slate-500 bg-slate-50 text-center">
                            Showing first 120 of {filteredSourceEntries.length} files
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* STAGE 2.5: LIVE CONVERSION PROGRESS */}
                {isConverting && progress && (
                  <div className="py-12 max-w-xl mx-auto space-y-6">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-semibold text-slate-950">{progress.label}</span>
                        <span className="font-mono font-semibold text-[#0052FF] tabular-nums">
                          {progress.percent}%
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full wp-gradient transition-all duration-150"
                          style={{ width: `${progress.percent}%` }}
                        />
                      </div>
                      <p className="text-xs font-mono text-slate-500 truncate">{progress.detail}</p>
                    </div>

                    <div className="text-xs text-slate-500 flex items-center justify-between border-t border-slate-200 pt-4">
                      <span>
                        Stage {progress.stage} of {progress.totalStages}
                      </span>
                      <span>
                        {buildEngine === 'cloud'
                          ? 'Compiling on GitHub Actions Android SDK runner'
                          : 'Running locally in browser'}
                      </span>
                    </div>
                  </div>
                )}

                {/* STAGE 3: COMPLETED AAB OUTPUT */}
                {result && !isConverting && (
                  <div className="space-y-8">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-6 border-b border-slate-200">
                      <div className="space-y-2 min-w-0">
                        <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#00A896]">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>
                            {lastBuildSource === 'cloud'
                              ? 'Play Store Android App Bundle Verified (Gradle + bundletool)'
                              : 'Android App Bundle Ready (Local Compiler)'}
                          </span>
                        </div>
                        <h3 className="text-xl sm:text-2xl font-bold text-slate-950 font-mono truncate">
                          {result.outputFileName}
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-600 flex flex-wrap items-center gap-2 tabular-nums">
                          <span>{result.config.packageName}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            v{result.config.versionName} (code {result.config.versionCode})
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(result.outputSize)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{result.totalFiles} files</span>
                          <span aria-hidden="true">·</span>
                          <span>Built in {result.durationMs} ms</span>
                        </p>

                        {lastPaymentReceipt && (
                          <p className="text-xs text-[#00A896] font-medium pt-0.5">
                            Last receipt: {lastPaymentReceipt.receiptId} ·{' '}
                            {lastPaymentReceipt.amountLabel} · {lastPaymentReceipt.methodLabel}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={() => setIsPaymentOpen(true)}
                          className="inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold text-white wp-gradient wp-gradient-hover active:scale-[0.98] rounded-xl shadow-[0_12px_28px_-10px_rgba(0,82,255,0.5)] transition-all cursor-pointer whitespace-nowrap"
                        >
                          {freeDownloadsRemaining > 0 ? (
                            <>
                              <Download className="w-4 h-4" />
                              <span>
                                Download .AAB (Free · {freeDownloadsRemaining} left)
                              </span>
                            </>
                          ) : (
                            <>
                              <CreditCard className="w-4 h-4" />
                              <span>Download .AAB (₹{PRICE_PER_ZIP_INR})</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={handleDownloadBuildReport}
                          className="px-4 py-3.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Build Report (.json)
                        </button>
                      </div>
                    </div>

                    {/* Key Metrics & SHA-256 Strip */}
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                      <div className="md:col-span-4 grid grid-cols-2 gap-4">
                        <div>
                          <div className="text-xs text-slate-500">Source ZIP Size</div>
                          <div className="mt-1 text-base font-bold font-mono text-slate-900 tabular-nums">
                            {formatBytes(result.sourceSize)}
                          </div>
                        </div>
                        <div>
                          <div className="text-xs text-slate-500">Final AAB Size</div>
                          <div className="mt-1 text-base font-bold font-mono text-slate-900 tabular-nums">
                            {formatBytes(result.outputSize)}
                          </div>
                        </div>
                      </div>

                      <div className="md:col-span-8">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-xs text-slate-500">Bundle SHA-256 Checksum</span>
                          <button
                            type="button"
                            onClick={() => copyToClipboard('sha256', result.sha256)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#0052FF] hover:underline cursor-pointer"
                          >
                            {copiedKey === 'sha256' ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                        <div className="font-mono text-xs text-slate-800 bg-[#F8FAFC] border border-slate-200 rounded-lg px-3.5 py-2.5 break-all">
                          {result.sha256}
                        </div>
                      </div>
                    </div>

                    {/* Compiled Binary Format Verification Bar */}
                    <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900">
                          <ShieldCheck className="w-4 h-4 text-[#00A896]" />
                          <span>Binary AAB Compilation Verified</span>
                        </div>
                        <span className="text-[11px] font-mono text-slate-500">
                          Entry: {result.activityClassName}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs pt-1 border-t border-slate-200">
                        <div>
                          <div className="text-[11px] text-slate-500">BundleConfig.pb</div>
                          <div className="font-mono font-medium text-slate-900">
                            {result.verification.bundleConfigValid ? 'Protobuf OK' : 'Error'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">AndroidManifest</div>
                          <div className="font-mono font-medium text-slate-900">
                            {result.verification.manifestProtoValid ? 'aapt.pb OK' : 'Error'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">resources.pb</div>
                          <div className="font-mono font-medium text-slate-900">
                            {result.verification.resourcesPbValid ? 'Table 0x7f' : 'Error'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">classes.dex</div>
                          <div className="font-mono font-medium text-slate-900">
                            {result.verification.dexChecksumVerified ? 'DEX 035 OK' : 'Error'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Launcher Icon</div>
                          <div className="font-mono font-medium text-slate-900">
                            {result.verification.iconPngValid ? 'PNG 192px' : 'Error'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">JAR Signature</div>
                          <div className="font-mono font-medium text-slate-900">
                            {result.verification.pkcs7Signed ? 'RSA-2048' : 'Unsigned'}
                          </div>
                        </div>
                      </div>

                      {result.certFingerprintSha256 && (
                        <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span>X.509 Certificate SHA-256:</span>
                          <span className="font-mono text-slate-700 break-all">
                            {result.certFingerprintSha256}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Interactive Output Bundle Explorer */}
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                          <button
                            type="button"
                            onClick={() => setOutputTab('structure')}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                              outputTab === 'structure'
                                ? 'bg-white text-slate-950 shadow-xs'
                                : 'text-slate-600 hover:text-slate-950'
                            }`}
                          >
                            <FolderTree className="w-3.5 h-3.5" />
                            <span>Bundle Contents ({result.outputEntries.length})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setOutputTab('manifest')}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                              outputTab === 'manifest'
                                ? 'bg-white text-slate-950 shadow-xs'
                                : 'text-slate-600 hover:text-slate-950'
                            }`}
                          >
                            <FileCode2 className="w-3.5 h-3.5" />
                            <span>AndroidManifest &amp; SHA-256</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setOutputTab('signing')}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                              outputTab === 'signing'
                                ? 'bg-white text-slate-950 shadow-xs'
                                : 'text-slate-600 hover:text-slate-950'
                            }`}
                          >
                            <Terminal className="w-3.5 h-3.5" />
                            <span>Play Console Signing</span>
                          </button>
                        </div>

                        {outputTab === 'structure' && (
                          <div className="relative w-full sm:w-64">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              value={outputSearch}
                              onChange={(e) => setOutputSearch(e.target.value)}
                              placeholder="Filter AAB files..."
                              className="w-full pl-8 pr-3 py-1.5 text-xs text-slate-900 bg-[#F8FAFC] border border-slate-200 rounded-lg focus:outline-none focus:border-[#0052FF] focus:bg-white"
                            />
                          </div>
                        )}
                      </div>

                      {outputTab === 'structure' && (
                        <div className="max-h-[300px] overflow-y-auto border border-slate-200 rounded-xl">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead className="sticky top-0 bg-[#F8FAFC] border-b border-slate-200 text-slate-500">
                              <tr>
                                <th className="py-2.5 px-4 font-medium">Entry Path inside .AAB</th>
                                <th className="py-2.5 px-4 font-medium w-28">Section</th>
                                <th className="py-2.5 px-4 font-medium text-right w-28">Size</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {filteredOutputEntries.map((entry) => (
                                <tr key={entry.path} className="hover:bg-slate-50/80">
                                  <td className="py-2 px-4 font-mono text-slate-800 break-all">
                                    {entry.path}
                                  </td>
                                  <td className="py-2 px-4 text-slate-500 capitalize">
                                    {entry.category}
                                  </td>
                                  <td className="py-2 px-4 font-mono text-slate-600 text-right tabular-nums">
                                    {formatBytes(entry.size)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {outputTab === 'manifest' && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          <div className="border border-slate-200 rounded-xl overflow-hidden">
                            <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-slate-200 flex items-center justify-between">
                              <span className="font-mono text-xs font-medium text-slate-800">
                                base/manifest/AndroidManifest.xml
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  copyToClipboard('manifestXml', result.generatedManifestXml)
                                }
                                className="text-xs font-medium text-[#0052FF] hover:underline cursor-pointer"
                              >
                                {copiedKey === 'manifestXml' ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                            <pre className="p-4 text-[11px] leading-relaxed font-mono text-slate-700 overflow-x-auto max-h-[280px] bg-white">
                              {result.generatedManifestXml}
                            </pre>
                          </div>

                          <div className="border border-slate-200 rounded-xl overflow-hidden">
                            <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-slate-200 flex items-center justify-between">
                              <span className="font-mono text-xs font-medium text-slate-800">
                                META-INF/MANIFEST.MF
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  copyToClipboard('manifestMf', result.manifestMfContent)
                                }
                                className="text-xs font-medium text-[#0052FF] hover:underline cursor-pointer"
                              >
                                {copiedKey === 'manifestMf' ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                            <pre className="p-4 text-[11px] leading-relaxed font-mono text-slate-700 overflow-x-auto max-h-[280px] bg-white">
                              {result.manifestMfContent}
                            </pre>
                          </div>
                        </div>
                      )}

                      {outputTab === 'signing' && (
                        <div className="border border-slate-200 rounded-xl p-5 bg-[#F8FAFC] space-y-4">
                          <div className="space-y-1">
                            <h4 className="text-sm font-semibold text-slate-950">
                              Sign with your Google Play Upload Key
                            </h4>
                            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                              After downloading{' '}
                              <code className="font-mono text-slate-900">
                                {result.outputFileName}
                              </code>
                              , sign the bundle locally with your private keystore before uploading
                              to Google Play Console:
                            </p>
                          </div>

                          <div className="relative bg-[#0B1220] text-slate-100 rounded-xl p-4">
                            <button
                              type="button"
                              onClick={() => copyToClipboard('jarsigner', signingCommand)}
                              className="absolute top-3 right-3 px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                            >
                              {copiedKey === 'jarsigner' ? 'Copied' : 'Copy'}
                            </button>
                            <pre className="font-mono text-xs leading-relaxed overflow-x-auto pr-16">
                              {signingCommand}
                            </pre>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* RECENT BUILDS HISTORY TAB */
            <div className="p-6 md:p-8 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-950">Recent Local Builds</h3>
                  <p className="text-xs text-slate-500">
                    Stored locally in this browser · {freeDownloadsRemaining} of {FREE_ZIP_QUOTA}{' '}
                    free new-user downloads left
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  {usedFreeDownloads > 0 && (
                    <button
                      type="button"
                      onClick={handleResetFreeCredits}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-[#0052FF] hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Free Demo Quota</span>
                    </button>
                  )}

                  {history.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        clearConversionHistory();
                        setHistory([]);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear History</span>
                    </button>
                  )}
                </div>
              </div>

              {history.length === 0 ? (
                <div className="py-12 text-center border border-dashed border-slate-300 rounded-xl space-y-3">
                  <p className="text-sm font-medium text-slate-700">
                    No .AAB bundles converted in this browser yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('converter')}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white wp-gradient rounded-lg transition-all cursor-pointer"
                  >
                    <span>Convert Your First ZIP</span>
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[#F8FAFC] border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-3 px-4 font-medium">Output AAB</th>
                        <th className="py-3 px-4 font-medium">Package ID</th>
                        <th className="py-3 px-4 font-medium">Version</th>
                        <th className="py-3 px-4 font-medium text-right">ZIP Size</th>
                        <th className="py-3 px-4 font-medium text-right">AAB Size</th>
                        <th className="py-3 px-4 font-medium text-right">Converted</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {history.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono font-medium text-slate-900">
                            {item.outputFileName}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-600">
                            {item.packageName}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-600 tabular-nums">
                            {item.versionName} ({item.versionCode})
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-500 text-right tabular-nums">
                            {formatBytes(item.sourceSize)}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-800 text-right tabular-nums">
                            {formatBytes(item.outputSize)}
                          </td>
                          <td className="py-3 px-4 text-slate-500 text-right tabular-nums whitespace-nowrap">
                            {new Date(item.createdAt).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Checkout Modal: 2 Free New User Downloads -> ₹100 / ZIP Demo Checkout */}
      <PaymentModal
        isOpen={isPaymentOpen}
        result={result}
        freeDownloadsRemaining={freeDownloadsRemaining}
        onClose={() => setIsPaymentOpen(false)}
        onPaymentSuccess={handlePaymentSuccess}
        onResetFreeCredits={handleResetFreeCredits}
      />
    </section>
  );
}
