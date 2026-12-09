const { deleteFiles, listFiles } = require('@huggingface/hub');
const { applyCors, verifyFirebaseUser } = require('./_auth');

const ALLOWED_EXTENSIONS = new Set(['pdf', 'doc', 'docx', 'ppt', 'pptx', 'txt', 'zip', 'png', 'jpg', 'jpeg', 'webp', 'heic']);

function sanitizeFilename(name) {
    if (!name || typeof name !== 'string') return '';
    let clean = name.split('?')[0];
    try { clean = decodeURIComponent(clean); } catch (_) {}
    const base = clean.split(/[/\\]/).pop();
    return base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
}

function getCleanBaseFileName(name) {
    if (!name) return '';
    const clean = name.split('?')[0];
    return clean.replace(/\.part\d+$/, '');
}

async function deleteFromHuggingFace(token, repo, fileName) {
    if (!fileName) return;
    const cleanRepo = repo.replace(/^datasets\//, '');
    const baseName = getCleanBaseFileName(fileName);
    if (!baseName || baseName === '.' || baseName === '..') return;

    try {
        const existingPaths = [];
        for await (const file of listFiles({ repo: { type: 'dataset', name: cleanRepo }, accessToken: token })) {
            if (file.path === baseName || file.path.startsWith(`${baseName}.part`)) {
                existingPaths.push(file.path);
            }
        }

        if (existingPaths.length > 0) {
            await deleteFiles({
                repo: { type: 'dataset', name: cleanRepo },
                accessToken: token,
                paths: existingPaths,
                commitTitle: `Delete material ${baseName}`
            });
            console.log(`[HF Delete] Successfully deleted ${existingPaths.length} file(s) for ${baseName}`);
        }
    } catch (e) {
        console.warn('[HF Delete] Notice:', e.message);
        throw e;
    }
}

module.exports = async function handler(req, res) {
    applyCors(req, res, 'POST, OPTIONS');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const authResult = await verifyFirebaseUser(req, ['admin']);
    if (!authResult.ok) {
        return res.status(authResult.status).json({ error: authResult.error });
    }

    const token = process.env.HF_TOKEN;
    const repo = process.env.HF_REPO || 'ThalaivarGokul447/nexus-materials';

    if (!token) {
        return res.status(500).json({ error: 'HF_TOKEN environment variable is not configured' });
    }

    try {
        const { fileUrl } = req.body || {};

        if (!fileUrl || typeof fileUrl !== 'string') {
            return res.status(400).json({ error: 'Missing or invalid fileUrl' });
        }

        let rawFileName = null;
        try {
            const urlObj = new URL(fileUrl);
            if (urlObj.protocol !== 'https:') {
                return res.status(400).json({ error: 'Only HTTPS Hugging Face URLs are permitted' });
            }
            if (urlObj.hostname !== 'huggingface.co' && !urlObj.hostname.endsWith('.huggingface.co')) {
                return res.status(403).json({ error: 'Only Hugging Face URLs are permitted for deletion' });
            }
            const parts = urlObj.pathname.split('/');
            try {
                rawFileName = decodeURIComponent(parts[parts.length - 1]);
            } catch (_) {
                return res.status(400).json({ error: 'Invalid URL encoding in fileUrl' });
            }
        } catch (e) {
            return res.status(400).json({ error: 'Invalid fileUrl format' });
        }

        const safeFileName = sanitizeFilename(rawFileName);
        if (!safeFileName) {
            return res.status(400).json({ error: 'Invalid file name' });
        }

        // Validate that base file has an allowed study material extension or part format
        const baseName = getCleanBaseFileName(safeFileName);
        const parts = baseName.split('.');
        const ext = parts.length >= 2 ? parts.pop().toLowerCase() : '';
        if (!ALLOWED_EXTENSIONS.has(ext)) {
            return res.status(400).json({ error: 'File type not permitted for deletion' });
        }

        await deleteFromHuggingFace(token, repo, safeFileName);

        return res.status(200).json({ success: true, message: 'Material deleted from Hugging Face Dataset' });
    } catch (error) {
        console.error('Delete API error:', error);
        return res.status(500).json({ error: error.message });
    }
};
