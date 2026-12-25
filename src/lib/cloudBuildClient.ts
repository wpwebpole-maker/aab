import { BundleConfigOptions } from './aabConverter';

export interface CloudBuildStatusResponse {
  configured: boolean;
  repoHint?: string;
  workflowFile: string;
}

export interface CloudBuildStartResponse {
  jobId: string;
  outputFileName: string;
  status: 'queued';
}

export interface CloudBuildJobPollResponse {
  jobId: string;
  status: 'queued' | 'in_progress' | 'completed' | 'failed';
  conclusion: string | null;
  currentStep: string;
  percent: number;
  runUrl: string | null;
  artifactReady: boolean;
  outputFileName: string;
  error?: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export async function fetchCloudBuildStatus(): Promise<CloudBuildStatusResponse> {
  try {
    const res = await fetch('/api/cloud-build/status');
    if (!res.ok) {
      return { configured: false, workflowFile: '.github/workflows/build-playstore-aab.yml' };
    }
    return (await res.json()) as CloudBuildStatusResponse;
  } catch {
    return { configured: false, workflowFile: '.github/workflows/build-playstore-aab.yml' };
  }
}

export async function startCloudBuild(
  zipFile: File,
  config: BundleConfigOptions,
  customIconPng?: Uint8Array | null
): Promise<CloudBuildStartResponse> {
  const zipBytes = new Uint8Array(await zipFile.arrayBuffer());
  const zipBase64 = uint8ToBase64(zipBytes);
  const iconPngBase64 = customIconPng ? uint8ToBase64(customIconPng) : undefined;

  const res = await fetch('/api/cloud-build/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: zipFile.name,
      zipBase64,
      iconPngBase64,
      config,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not start Play Store cloud build.');
  }
  return data as CloudBuildStartResponse;
}

export async function pollCloudBuildJob(jobId: string): Promise<CloudBuildJobPollResponse> {
  const res = await fetch(`/api/cloud-build/job/${encodeURIComponent(jobId)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not check cloud build status.');
  }
  return data as CloudBuildJobPollResponse;
}

export async function downloadCloudBuildAab(jobId: string): Promise<{
  blob: Blob;
  sha256: string;
}> {
  const res = await fetch(`/api/cloud-build/download/${encodeURIComponent(jobId)}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Could not download compiled .aab artifact.');
  }
  const blob = await res.blob();
  const buf = await blob.arrayBuffer();
  const hashBuf = await crypto.subtle.digest('SHA-256', buf);
  const sha256 = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { blob, sha256 };
}
