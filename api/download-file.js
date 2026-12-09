// Vercel / Serverless Proxy Function — Secure Asset Download with CORS
// Accepts assetId or url parameter.
// For Hugging Face Datasets URLs: Issues 302 redirect for direct CORS browser fetch.
// For Legacy GitHub Release Assets / Asset ID: Streams raw binary from GitHub API with CORS headers.

const { Readable } = require('stream');
const { applyCors, verifyFirebaseUser } = require('./_auth');

// Allowed hostnames for the streaming proxy to prevent SSRF and open proxy abuse
const ALLOWED_HOSTS = [
    'huggingface.co',
    'cdn-lfs.huggingface.co',
    'api.github.com',
    'github.com',
    'raw.githubusercontent.com',
    'github-releases.githubusercontent.com',
    'release-assets.githubusercontent.com',
    'objects.githubusercontent.com'
];

const MIME_BY_EXT = {
    pdf: 'application/pdf',
    zip: 'application/zip',
    txt: 'text/plain; charset=utf-8',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    heic: 'image/heic',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};

function inferMimeType(filename, url, upstreamType) {
    const cleanName = (filename || '').split('?')[0].trim();
    let cleanUrlPath = '';
    try { cleanUrlPath = new URL(url || '').pathname; } catch (_) { cleanUrlPath = (url || '').split('?')[0]; }
    const candidate = cleanName || cleanUrlPath;
    const ext = candidate.includes('.') ? candidate.split('.').pop().toLowerCase() : '';
    if (ext && MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
    if (upstreamType && !upstreamType.includes('octet-stream')) return upstreamType;
    return 'application/octet-stream';
}

function isAllowedHost(hostname) {
    if (!hostname) return false;
    const lower = hostname.toLowerCase();
    return ALLOWED_HOSTS.some(allowed => lower === allowed || lower.endsWith('.' + allowed));
}

function sanitizeFilename(filename) {
    if (!filename) return 'material.pdf';
    const clean = filename.replace(/[\r\n\x00-\x1f\x7f"';\\]/g, '_').trim();
    return clean || 'material.pdf';
}

module.exports = async function handler(req, res) {
    applyCors(req, res, 'GET, OPTIONS');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

    const { assetId, url, filename, view } = req.query || {};
    const token = process.env.GITHUB_TOKEN;
    const repo = process.env.GITHUB_REPO || 'gokultn592-netizen/NEXUS';

    if (!assetId && !url) {
        return res.status(400).json({ error: 'Missing assetId or url parameter' });
    }

    try {
        let parsedUrl = null;
        if (url) {
            try {
                parsedUrl = new URL(url);
            } catch (e) {
                return res.status(400).json({ error: 'Invalid URL format' });
            }

            if (parsedUrl.protocol !== 'https:') {
                return res.status(400).json({ error: 'Only HTTPS URLs are allowed' });
            }

            if (!isAllowedHost(parsedUrl.hostname)) {
                return res.status(403).json({ error: 'Domain not permitted for streaming proxy' });
            }

            // If it's a verified Hugging Face URL, issue 302 redirect for direct browser fetch
            if (parsedUrl.hostname === 'huggingface.co' || parsedUrl.hostname.endsWith('.huggingface.co')) {
                return res.redirect(302, parsedUrl.href);
            }
        }

        let targetFetchUrl = parsedUrl ? parsedUrl.href : null;
        const fetchHeaders = { 'User-Agent': 'NEXUS-App' };

        if (assetId || (parsedUrl && parsedUrl.hostname === 'api.github.com')) {
            const authResult = await verifyFirebaseUser(req, ['admin', 'friend']);
            if (!authResult.ok) {
                return res.status(authResult.status).json({ error: authResult.error });
            }
        }

        if (assetId) {
            const cleanAssetId = String(assetId).trim();
            if (!/^\d+$/i.test(cleanAssetId)) {
                return res.status(400).json({ error: 'Invalid assetId format' });
            }
            targetFetchUrl = `https://api.github.com/repos/${repo}/releases/assets/${cleanAssetId}`;
            if (token) fetchHeaders['Authorization'] = `token ${token}`;
            fetchHeaders['Accept'] = 'application/octet-stream';
        } else if (parsedUrl && parsedUrl.hostname === 'api.github.com') {
            const expectedPrefix = `/repos/${repo}/releases/assets/`;
            if (!parsedUrl.pathname.startsWith(expectedPrefix)) {
                return res.status(403).json({ error: 'GitHub API path not permitted' });
            }
            if (token) fetchHeaders['Authorization'] = `token ${token}`;
            fetchHeaders['Accept'] = 'application/octet-stream';
        }

        let currentUrl = targetFetchUrl;
        let currentHeaders = fetchHeaders;
        let fileRes = null;
        for (let hop = 0; hop <= 3; hop++) {
            fileRes = await fetch(currentUrl, { headers: currentHeaders, redirect: 'manual' });
            if (fileRes.status >= 300 && fileRes.status < 400) {
                if (hop === 3) return res.status(502).json({ error: 'Too many upstream redirects' });
                const loc = fileRes.headers.get('location');
                if (!loc) return res.status(502).json({ error: 'Invalid upstream redirect' });
                const redirectUrl = new URL(loc, currentUrl);
                if (redirectUrl.protocol !== 'https:' || !isAllowedHost(redirectUrl.hostname)) {
                    return res.status(403).json({ error: 'Redirect target not permitted' });
                }
                currentUrl = redirectUrl.href;
                currentHeaders = { 'User-Agent': 'NEXUS-App' };
                continue;
            }
            break;
        }

        if (!fileRes.ok) {
            return res.status(fileRes.status).send(`Failed to fetch asset (${fileRes.status}): ${fileRes.statusText}`);
        }

        const rawContentType = fileRes.headers.get('content-type') || '';
        const contentType = inferMimeType(filename, url, rawContentType);

        res.setHeader('Content-Type', contentType);

        const safeFilename = sanitizeFilename(filename);
        const asciiFilename = safeFilename.replace(/[^\x20-\x7e]/g, '_');
        if (view === 'download' || (filename && view !== 'inline' && view !== '1' && view !== 'true')) {
            res.setHeader('Content-Disposition', `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`);
        } else {
            res.setHeader('Content-Disposition', 'inline');
        }

        const contentLength = fileRes.headers.get('content-length');
        if (contentLength) res.setHeader('Content-Length', contentLength);

        // Stream binary directly to client with CORS headers
        if (!fileRes.body) {
            return res.status(502).json({ error: 'Empty upstream response body' });
        }
        const nodeStream = Readable.fromWeb(fileRes.body);
        nodeStream.on('error', (streamErr) => {
            console.error('Stream error in download-file proxy:', streamErr);
            if (!res.headersSent) res.status(502).json({ error: 'Upstream stream error' });
            else res.end();
        });
        nodeStream.pipe(res);
    } catch (err) {
        console.error('Error in download-file streaming proxy:', err);
        return res.status(500).json({ error: err.message });
    }
};
