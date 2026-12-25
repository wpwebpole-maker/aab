import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const WORKFLOW_FILE = 'build-playstore-aab.yml';
const MAX_ZIP_BYTES = 30 * 1024 * 1024;
const MAX_ICON_BYTES = 5 * 1024 * 1024;
const JOB_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_TRACKED_JOBS = 200;

interface JobRecord {
  jobId: string;
  outputFileName: string;
  startedAtMs: number;
  runId: number | null;
  runUrl: string | null;
  artifactId: number | null;
}

const jobRegistry = new Map<string, JobRecord>();

function pruneJobs(): void {
  const now = Date.now();
  for (const [id, rec] of jobRegistry.entries()) {
    if (now - rec.startedAtMs > JOB_TTL_MS) {
      jobRegistry.delete(id);
    }
  }
  while (jobRegistry.size > MAX_TRACKED_JOBS) {
    const oldestKey = jobRegistry.keys().next().value;
    if (!oldestKey) break;
    jobRegistry.delete(oldestKey);
  }
}

interface GitHubEnvConfig {
  token: string;
  owner: string;
  repo: string;
  ref: string;
}

function getGitHubConfig(): GitHubEnvConfig | null {
  const token = (process.env.GITHUB_TOKEN || '').trim();
  const owner = (process.env.GITHUB_REPO_OWNER || '').trim();
  const repo = (process.env.GITHUB_REPO_NAME || '').trim();
  const ref = (process.env.GITHUB_WORKFLOW_REF || 'main').trim() || 'main';

  if (!token || !owner || !repo) return null;
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) return null;
  if (!/^[A-Za-z0-9_./-]+$/.test(ref)) return null;

  return { token, owner, repo, ref };
}

async function ghApi<T>(
  cfg: GitHubEnvConfig,
  endpoint: string,
  init: RequestInit = {}
): Promise<T> {
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}${endpoint}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${cfg.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'WPWebpole-AAB-Server',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`GitHub API ${res.status}: ${text.slice(0, 200)}`);
  }
  return (text ? JSON.parse(text) : undefined) as T;
}

function sanitizeSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'app-bundle'
  );
}

function validateAndSanitizeConfig(raw: Record<string, unknown>) {
  const packageName = String(raw?.packageName || '').trim();
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(packageName)) {
    throw new Error('Invalid Android package name format.');
  }

  const appName =
    String(raw?.appName || '')
      .replace(/[\x00-\x1f<>"]/g, '')
      .trim()
      .slice(0, 80) || 'WPWebpole App';

  const versionName =
    String(raw?.versionName || '1.0.0')
      .replace(/[^0-9A-Za-z._-]/g, '')
      .slice(0, 32) || '1.0.0';

  const versionCode = Number(raw?.versionCode ?? 1);
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > 2100000000) {
    throw new Error('Version code must be a positive integer.');
  }

  const minSdkVersion = Number(raw?.minSdkVersion ?? 24);
  const targetSdkVersion = Number(raw?.targetSdkVersion ?? 34);
  if (
    !Number.isInteger(minSdkVersion) ||
    !Number.isInteger(targetSdkVersion) ||
    minSdkVersion < 21 ||
    targetSdkVersion > 35 ||
    minSdkVersion > targetSdkVersion
  ) {
    throw new Error('Invalid SDK version range.');
  }

  const keyAlias =
    String(raw?.keyAlias || 'upload-key')
      .replace(/[^A-Za-z0-9_-]/g, '')
      .slice(0, 32) || 'upload-key';

  const organization =
    String(raw?.organization || 'WPWebpole')
      .replace(/[^A-Za-z0-9 ._-]/g, '')
      .slice(0, 48) || 'WPWebpole';

  return {
    appName,
    packageName,
    versionName,
    versionCode,
    minSdkVersion,
    targetSdkVersion,
    splitAbi: Boolean(raw?.splitAbi ?? true),
    splitDensity: Boolean(raw?.splitDensity ?? true),
    splitLanguage: Boolean(raw?.splitLanguage ?? true),
    keyAlias,
    organization,
  };
}

async function createAtomicQueueCommit(
  cfg: GitHubEnvConfig,
  jobId: string,
  configJson: string,
  zipBase64: string,
  iconPngBase64?: string
): Promise<void> {
  const refData = await ghApi<{ object: { sha: string } }>(
    cfg,
    `/git/ref/heads/${encodeURIComponent(cfg.ref)}`
  );
  const headCommitSha = refData.object.sha;

  const commitData = await ghApi<{ tree: { sha: string } }>(
    cfg,
    `/git/commits/${headCommitSha}`
  );
  const baseTreeSha = commitData.tree.sha;

  // Create blobs in parallel
  const configBlobPromise = ghApi<{ sha: string }>(cfg, '/git/blobs', {
    method: 'POST',
    body: JSON.stringify({
      content: Buffer.from(configJson, 'utf-8').toString('base64'),
      encoding: 'base64',
    }),
  });

  const zipBlobPromise = ghApi<{ sha: string }>(cfg, '/git/blobs', {
    method: 'POST',
    body: JSON.stringify({
      content: zipBase64,
      encoding: 'base64',
    }),
  });

  const iconBlobPromise = iconPngBase64
    ? ghApi<{ sha: string }>(cfg, '/git/blobs', {
        method: 'POST',
        body: JSON.stringify({
          content: iconPngBase64,
          encoding: 'base64',
        }),
      })
    : Promise.resolve(null);

  const [configBlob, zipBlob, iconBlob] = await Promise.all([
    configBlobPromise,
    zipBlobPromise,
    iconBlobPromise,
  ]);

  const treeEntries: Array<{ path: string; mode: string; type: string; sha: string }> = [
    { path: `.build-queue/${jobId}/config.json`, mode: '100644', type: 'blob', sha: configBlob.sha },
    { path: `.build-queue/${jobId}/payload.zip`, mode: '100644', type: 'blob', sha: zipBlob.sha },
  ];

  if (iconBlob) {
    treeEntries.push({
      path: `.build-queue/${jobId}/icon.png`,
      mode: '100644',
      type: 'blob',
      sha: iconBlob.sha,
    });
  }

  const newTree = await ghApi<{ sha: string }>(cfg, '/git/trees', {
    method: 'POST',
    body: JSON.stringify({
      base_tree: baseTreeSha,
      tree: treeEntries,
    }),
  });

  const newCommit = await ghApi<{ sha: string }>(cfg, '/git/commits', {
    method: 'POST',
    body: JSON.stringify({
      message: `build(aab): queue job ${jobId}`,
      tree: newTree.sha,
      parents: [headCommitSha],
    }),
  });

  await ghApi(cfg, `/git/refs/heads/${encodeURIComponent(cfg.ref)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      sha: newCommit.sha,
      force: false,
    }),
  });
}

function mapStepToProgress(
  status: string,
  conclusion: string | null,
  activeStepName: string | null
): { currentStep: string; percent: number } {
  if (status === 'completed') {
    if (conclusion === 'success') {
      return { currentStep: 'Verified with bundletool · Play Store .AAB ready', percent: 100 };
    }
    return { currentStep: `Build finished with status: ${conclusion || 'failed'}`, percent: 100 };
  }

  if (status === 'queued' || !activeStepName) {
    return { currentStep: 'Queued on GitHub Actions Android SDK runner...', percent: 18 };
  }

  const lower = activeStepName.toLowerCase();
  if (lower.includes('checkout') || lower.includes('validate')) {
    return { currentStep: 'Preparing workspace & validating ZIP archive', percent: 28 };
  }
  if (lower.includes('jdk') || lower.includes('gradle') && lower.includes('set up')) {
    return { currentStep: 'Setting up JDK 17 & Android Gradle environment', percent: 40 };
  }
  if (lower.includes('generate android')) {
    return { currentStep: 'Generating Android Gradle project & launcher icons', percent: 52 };
  }
  if (lower.includes('compile release')) {
    return { currentStep: 'Compiling Release .AAB with Android SDK, AAPT2 & Gradle', percent: 72 };
  }
  if (lower.includes('bundletool')) {
    return { currentStep: 'Validating .AAB with Google official bundletool', percent: 88 };
  }
  if (lower.includes('upload') || lower.includes('clean')) {
    return { currentStep: 'Finalizing signed Play Store .AAB artifact', percent: 95 };
  }

  return { currentStep: activeStepName, percent: 60 };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '45mb' }));

  // 1. Check whether GitHub Actions Play Store cloud build is configured
  app.get('/api/cloud-build/status', (_req, res) => {
    const cfg = getGitHubConfig();
    res.json({
      configured: Boolean(cfg),
      repoHint: cfg ? `${cfg.owner}/${cfg.repo}` : undefined,
      workflowFile: `.github/workflows/${WORKFLOW_FILE}`,
    });
  });

  // 2. Upload ZIP & trigger automatic GitHub Actions Android SDK + Gradle build
  app.post('/api/cloud-build/start', async (req, res) => {
    const cfg = getGitHubConfig();
    if (!cfg) {
      res.status(503).json({
        error:
          'Play Store Cloud Build is not configured yet. Set GITHUB_TOKEN, GITHUB_REPO_OWNER, and GITHUB_REPO_NAME in AI Studio Secrets.',
      });
      return;
    }

    try {
      const body = req.body as {
        zipBase64?: string;
        iconPngBase64?: string;
        config?: Record<string, unknown>;
      };

      if (!body || typeof body.zipBase64 !== 'string' || !body.zipBase64.length) {
        res.status(400).json({ error: 'Missing ZIP archive payload.' });
        return;
      }

      const zipBuffer = Buffer.from(body.zipBase64, 'base64');
      if (zipBuffer.byteLength < 22 || zipBuffer.byteLength > MAX_ZIP_BYTES) {
        res.status(400).json({
          error: 'ZIP archive must be between 22 bytes and 30 MB for cloud builds.',
        });
        return;
      }
      if (zipBuffer[0] !== 0x50 || zipBuffer[1] !== 0x4b) {
        res.status(400).json({ error: 'Uploaded file is not a valid ZIP archive.' });
        return;
      }

      let cleanIconBase64: string | undefined;
      if (typeof body.iconPngBase64 === 'string' && body.iconPngBase64.length > 0) {
        const iconBuf = Buffer.from(body.iconPngBase64, 'base64');
        if (
          iconBuf.byteLength > MAX_ICON_BYTES ||
          iconBuf.byteLength < 32 ||
          iconBuf[0] !== 0x89 ||
          iconBuf[1] !== 0x50 ||
          iconBuf[2] !== 0x4e ||
          iconBuf[3] !== 0x47
        ) {
          res.status(400).json({ error: 'Custom app icon must be a valid PNG under 5 MB.' });
          return;
        }
        cleanIconBase64 = body.iconPngBase64;
      }

      const safeConfig = validateAndSanitizeConfig(body.config || {});
      const jobId = crypto.randomBytes(8).toString('hex');
      const outputFileName = `${sanitizeSlug(safeConfig.appName)}-v${safeConfig.versionName}.aab`;

      // Commit build payload atomically to .build-queue/<jobId>/
      await createAtomicQueueCommit(
        cfg,
        jobId,
        JSON.stringify(safeConfig, null, 2),
        body.zipBase64,
        cleanIconBase64
      );

      // Dispatch GitHub Actions workflow
      await ghApi(cfg, `/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
        method: 'POST',
        body: JSON.stringify({
          ref: cfg.ref,
          inputs: { job_id: jobId },
        }),
      });

      pruneJobs();
      jobRegistry.set(jobId, {
        jobId,
        outputFileName,
        startedAtMs: Date.now(),
        runId: null,
        runUrl: null,
        artifactId: null,
      });

      res.json({
        jobId,
        outputFileName,
        status: 'queued',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to start cloud build.';
      res.status(500).json({ error: msg });
    }
  });

  // 3. Poll live GitHub Actions Android SDK build status
  app.get('/api/cloud-build/job/:jobId', async (req, res) => {
    const cfg = getGitHubConfig();
    if (!cfg) {
      res.status(503).json({ error: 'Cloud build not configured.' });
      return;
    }

    const jobId = req.params.jobId;
    if (!/^[a-f0-9]{16}$/.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }

    const record = jobRegistry.get(jobId) || {
      jobId,
      outputFileName: `wpwebpole-${jobId.slice(0, 6)}.aab`,
      startedAtMs: Date.now() - 60_000,
      runId: null,
      runUrl: null,
      artifactId: null,
    };

    try {
      // First check if artifact already exists for this exact jobId
      const artifactName = `wpwebpole-aab-${jobId}`;
      const artifactsData = await ghApi<{
        artifacts: Array<{ id: number; name: string; expired: boolean; workflow_run?: { id: number } }>;
      }>(cfg, `/actions/artifacts?name=${encodeURIComponent(artifactName)}`);

      const matchedArtifact = artifactsData.artifacts?.find(
        (a) => a.name === artifactName && !a.expired
      );

      if (matchedArtifact) {
        record.artifactId = matchedArtifact.id;
        if (matchedArtifact.workflow_run?.id) {
          record.runId = matchedArtifact.workflow_run.id;
        }
        jobRegistry.set(jobId, record);
        res.json({
          jobId,
          status: 'completed',
          conclusion: 'success',
          currentStep: 'Compiled with Android SDK & verified by bundletool',
          percent: 100,
          runUrl: record.runUrl,
          artifactReady: true,
          outputFileName: record.outputFileName,
        });
        return;
      }

      // Otherwise inspect recent workflow runs
      const runsData = await ghApi<{
        workflow_runs: Array<{
          id: number;
          status: string;
          conclusion: string | null;
          html_url: string;
          created_at: string;
        }>;
      }>(cfg, `/actions/workflows/${WORKFLOW_FILE}/runs?event=workflow_dispatch&per_page=10`);

      let run = record.runId
        ? runsData.workflow_runs.find((r) => r.id === record.runId)
        : runsData.workflow_runs.find(
            (r) => new Date(r.created_at).getTime() >= record.startedAtMs - 15_000
          );

      if (!run) {
        res.json({
          jobId,
          status: 'queued',
          conclusion: null,
          currentStep: 'Waiting for GitHub Actions runner to pick up job...',
          percent: 14,
          runUrl: null,
          artifactReady: false,
          outputFileName: record.outputFileName,
        });
        return;
      }

      record.runId = run.id;
      record.runUrl = run.html_url;
      jobRegistry.set(jobId, record);

      // Fetch active step name for crisp live progress
      let activeStepName: string | null = null;
      try {
        const jobsData = await ghApi<{
          jobs: Array<{ steps?: Array<{ name: string; status: string }> }>;
        }>(cfg, `/actions/runs/${run.id}/jobs`);
        const steps = jobsData.jobs?.[0]?.steps || [];
        const runningStep = steps.find((s) => s.status === 'in_progress');
        activeStepName = runningStep?.name || steps[steps.length - 1]?.name || null;
      } catch {
        // Non-fatal
      }

      const { currentStep, percent } = mapStepToProgress(
        run.status,
        run.conclusion,
        activeStepName
      );

      if (run.status === 'completed' && run.conclusion !== 'success') {
        res.json({
          jobId,
          status: 'failed',
          conclusion: run.conclusion,
          currentStep,
          percent: 100,
          runUrl: run.html_url,
          artifactReady: false,
          outputFileName: record.outputFileName,
          error: `Android SDK cloud build failed (${run.conclusion || 'error'}). Check workflow logs for details.`,
        });
        return;
      }

      res.json({
        jobId,
        status: run.status === 'completed' ? 'in_progress' : run.status,
        conclusion: run.conclusion,
        currentStep,
        percent: run.status === 'completed' ? 96 : percent,
        runUrl: run.html_url,
        artifactReady: false,
        outputFileName: record.outputFileName,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to check cloud build status.',
      });
    }
  });

  // 4. Proxy-download the real Play-Store-ready .aab from GitHub Actions Artifact
  app.get('/api/cloud-build/download/:jobId', async (req, res) => {
    const cfg = getGitHubConfig();
    if (!cfg) {
      res.status(503).json({ error: 'Cloud build not configured.' });
      return;
    }

    const jobId = req.params.jobId;
    if (!/^[a-f0-9]{16}$/.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }

    try {
      const record = jobRegistry.get(jobId);
      const artifactName = `wpwebpole-aab-${jobId}`;
      let artifactId = record?.artifactId ?? null;

      if (!artifactId) {
        const artifactsData = await ghApi<{
          artifacts: Array<{ id: number; name: string; expired: boolean }>;
        }>(cfg, `/actions/artifacts?name=${encodeURIComponent(artifactName)}`);
        const found = artifactsData.artifacts?.find(
          (a) => a.name === artifactName && !a.expired
        );
        if (!found) {
          res.status(404).json({ error: 'Compiled .AAB artifact is not ready or has expired.' });
          return;
        }
        artifactId = found.id;
      }

      // Step A: Request signed redirect URL from GitHub API without leaking Bearer token on redirect
      const zipEndpoint = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/actions/artifacts/${artifactId}/zip`;
      const redirectRes = await fetch(zipEndpoint, {
        redirect: 'manual',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${cfg.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'WPWebpole-AAB-Server',
        },
      });

      let artifactZipBuf: Buffer;
      if (redirectRes.status >= 300 && redirectRes.status < 400) {
        const signedUrl = redirectRes.headers.get('location');
        if (!signedUrl) {
          throw new Error('GitHub did not return an artifact download URL.');
        }
        const parsed = new URL(signedUrl);
        if (parsed.protocol !== 'https:') {
          throw new Error('Unexpected artifact download protocol.');
        }
        const dlRes = await fetch(signedUrl);
        if (!dlRes.ok) {
          throw new Error(`Artifact download failed with HTTP ${dlRes.status}`);
        }
        artifactZipBuf = Buffer.from(await dlRes.arrayBuffer());
      } else if (redirectRes.ok) {
        artifactZipBuf = Buffer.from(await redirectRes.arrayBuffer());
      } else {
        throw new Error(`GitHub artifact API returned HTTP ${redirectRes.status}`);
      }

      // Step B: Extract the actual app-release.aab inside the GitHub artifact wrapper ZIP
      const wrapperZip = await JSZip.loadAsync(artifactZipBuf);
      const aabFileKey = Object.keys(wrapperZip.files).find((k) => k.endsWith('.aab'));
      if (!aabFileKey) {
        res.status(500).json({ error: 'Compiled artifact did not contain an .aab file.' });
        return;
      }

      const aabBuffer = await wrapperZip.file(aabFileKey)!.async('nodebuffer');
      const downloadName = record?.outputFileName || `wpwebpole-${jobId.slice(0, 6)}.aab`;

      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
      res.setHeader('Content-Length', String(aabBuffer.byteLength));
      res.send(aabBuffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to fetch compiled .aab file.',
      });
    }
  });

  // Frontend serving: Vite middleware in dev, static dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WPWebpole AAB server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
