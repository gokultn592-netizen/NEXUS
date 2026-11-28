const ALLOWED_ORIGINS = new Set([
    'https://nexus-e7a36.web.app',
    'https://nexus-e7a36.firebaseapp.com'
]);

function isAllowedOrigin(origin) {
    if (!origin || typeof origin !== 'string') return false;
    if (ALLOWED_ORIGINS.has(origin)) return true;
    return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

function applyCors(req, res, methods = 'POST, OPTIONS') {
    const origin = req.headers && req.headers.origin;
    if (origin && isAllowedOrigin(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
    } else {
        res.setHeader('Access-Control-Allow-Origin', 'https://nexus-e7a36.web.app');
    }
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', methods);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('X-Content-Type-Options', 'nosniff');
}

async function verifyFirebaseUser(req, requiredRoles = ['admin']) {
    const authHeader = (req.headers && req.headers.authorization) || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match || !match[1]) {
        return { ok: false, status: 401, error: 'Missing Authorization Bearer token' };
    }
    const idToken = match[1].trim();
    const apiKey = process.env.FIREBASE_API_KEY;
    if (!apiKey) {
        return { ok: false, status: 500, error: 'FIREBASE_API_KEY is not configured' };
    }

    let uid = null;
    try {
        const lookupRes = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken })
            }
        );
        if (!lookupRes.ok) {
            return { ok: false, status: 401, error: 'Invalid or expired Firebase ID token' };
        }
        const lookupData = await lookupRes.json();
        uid = lookupData?.users?.[0]?.localId || null;
        if (!uid) {
            return { ok: false, status: 401, error: 'Unable to resolve authenticated user' };
        }
    } catch (e) {
        return { ok: false, status: 401, error: 'Token verification failed' };
    }

    try {
        const docRes = await fetch(
            `https://firestore.googleapis.com/v1/projects/nexus-e7a36/databases/(default)/documents/users/${encodeURIComponent(uid)}`,
            {
                headers: { Authorization: `Bearer ${idToken}` }
            }
        );
        if (!docRes.ok) {
            return { ok: false, status: 403, error: 'User role record not accessible' };
        }
        const docData = await docRes.json();
        const role = docData?.fields?.role?.stringValue || '';
        if (!requiredRoles.includes(role)) {
            return { ok: false, status: 403, error: 'Insufficient permissions' };
        }
        return { ok: true, uid, role };
    } catch (e) {
        return { ok: false, status: 403, error: 'Role verification failed' };
    }
}

module.exports = { applyCors, verifyFirebaseUser };
