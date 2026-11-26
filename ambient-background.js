/**
 * NEXUS AmbientBackground — Interactive Pixel-ASCII Grid Canvas Renderer
 * Renders 7 procedural animated creature themes onto a crisp 10px discrete matrix grid
 * with luminance-mapped monospace ASCII/numeric glyphs, decaying pixel motion trails,
 * optional boundary masking (e.g. strictly below marquee), smooth theme fade transitions,
 * visibility pausing, and reduced-motion accessibility support.
 */
(function (global) {
    'use strict';

    const STORAGE_KEY = 'nexus-bg-theme';
    const CELL_SIZE = 10;
    const GLYPHS = ['.', ':', '-', '=', '+', '*', '%', '#', '0', '1', '2', '5', '8'];
    const TRANSITION_MS = 340;
    const DPR_CAP = 2;

    const THEMES = [
        { id: 'butterfly', label: 'Butterfly', dotColor: '#3b82f6' },
        { id: 'koi', label: 'Koi', dotColor: '#f59e0b' },
        { id: 'jellyfish', label: 'Jellyfish', dotColor: '#d946ef' },
        { id: 'dragonfly', label: 'Dragonfly', dotColor: '#10b981' },
        { id: 'frog', label: 'Frog', dotColor: '#22c55e' },
        { id: 'crane', label: 'Crane', dotColor: '#e5e7eb' },
        { id: 'crab', label: 'Crab', dotColor: '#ef4444' }
    ];

    const VALID_IDS = new Set(THEMES.map((t) => t.id).concat(['off']));

    // ---------- Math & Geometry Helpers ----------
    function clamp(v, lo, hi) {
        return v < lo ? lo : v > hi ? hi : v;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function smoothstep(edge0, edge1, x) {
        const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
        return t * t * (3 - 2 * t);
    }

    function distToSegment(px, py, ax, ay, bx, by) {
        const vx = bx - ax;
        const vy = by - ay;
        const wx = px - ax;
        const wy = py - ay;
        const c1 = vx * wx + vy * wy;
        if (c1 <= 0) return Math.hypot(px - ax, py - ay);
        const c2 = vx * vx + vy * vy;
        if (c2 <= c1) return Math.hypot(px - bx, py - by);
        const b = c1 / c2;
        return Math.hypot(px - (ax + b * vx), py - (ay + b * vy));
    }

    function ellipseNorm(lx, ly, cx, cy, rx, ry, rot) {
        let dx = lx - cx;
        let dy = ly - cy;
        if (rot) {
            const c = Math.cos(rot);
            const s = Math.sin(rot);
            const rxp = dx * c - dy * s;
            const ryp = dx * s + dy * c;
            dx = rxp;
            dy = ryp;
        }
        return Math.hypot(dx / rx, dy / ry);
    }

    function randRange(min, max) {
        return min + Math.random() * (max - min);
    }

    function wrapCoord(val, max) {
        if (max <= 0) return val;
        return ((val % max) + max) % max;
    }

    // ---------- Procedural Creature Samplers (High-Resolution Video Reference) ----------
    // Standard local frame: +lx = forward nose/head, ly = lateral left/right axis.
    // Creatures span ~180–260px at scale 1.0 (~18–26 cells on a 10px grid).

    function sampleButterfly(lx, ly, inst, time, out) {
        const flap = Math.cos(time * inst.animSpeed + inst.phase);
        const wingWidth = 0.24 + 0.76 * Math.abs(flap);
        const ay = Math.abs(ly);

        // Dark central thorax/abdomen spine with crisp antenna lines
        const dBody = distToSegment(lx, ly, -42, 0, 32, 0);
        const bodyRadius = lx > 8 ? 5.8 : 4.6;
        const bodyLum = smoothstep(bodyRadius + 4.5, bodyRadius * 0.35, dBody);

        const dAnt = distToSegment(lx, ay, 28, 2.5, 52, 16);
        const antLum = smoothstep(3.8, 0.5, dAnt) * 0.75;

        // Distinct separated 4-wing silhouette with crisp V-notch between fore & hind wings
        const wy = ay / wingWidth;
        if (wy < 4.5 && bodyLum <= 0.05 && antLum <= 0.05) return false;

        // Forewing (large swept upper lobe)
        const eForeMain = ellipseNorm(lx, wy, 22, 46, 30, 40, -0.44);
        const eForeTip = ellipseNorm(lx, wy, 38, 68, 17, 22, -0.52);
        const eFore = Math.min(eForeMain, eForeTip);

        // Hindwing (smaller rounded lower lobe separated by indentation near lx ~ -6)
        const eHind = ellipseNorm(lx, wy, -28, 30, 26, 24, 0.42);
        const wingNorm = Math.min(eFore, eHind);

        const wingLum = smoothstep(1.08, 0.62, wingNorm);
        const lum = Math.max(bodyLum, antLum, wingLum);
        if (lum <= 0.03) return false;

        // Wing pattern: bright cyan-white inner patches, vivid blue mid-wing, deep indigo outer rim
        const dForeSpot = Math.hypot((lx - 20) * 0.9, wy - 44);
        const dHindSpot = Math.hypot(lx + 26, wy - 28);
        const spot = Math.max(smoothstep(18, 3, dForeSpot), smoothstep(12, 2, dHindSpot));
        const angle = Math.atan2(wy, lx + 4);
        const vein = Math.pow(Math.abs(Math.sin(angle * 8.0)), 6) * smoothstep(1.0, 0.25, wingNorm);
        const isRim = smoothstep(0.70, 0.96, wingNorm);

        let r = 59, g = 130, b = 246; // #3b82f6 royal blue
        if (bodyLum > wingLum * 0.9) {
            // Deep indigo-blue central body
            r = 49; g = 46; b = 129;
            if (lx > 12) {
                r = 96; g = 165; b = 250;
            }
        } else {
            // Deepen outer wing borders toward indigo
            r = lerp(r, 37, isRim * 0.65);
            g = lerp(g, 72, isRim * 0.65);
            b = lerp(b, 215, isRim * 0.45);
            // Bright ice-blue / white inner wing highlights & veins
            const hi = clamp(Math.max(spot * 0.88, vein * 0.48), 0, 1);
            r = lerp(r, 186, hi);
            g = lerp(g, 230, hi);
            b = lerp(b, 253, hi);
        }

        out.lum = clamp(lum * (0.78 + 0.22 * spot), 0, 1);
        out.r = r;
        out.g = g;
        out.b = b;
        out.glyphHint = antLum > 0.35 ? '/' : (bodyLum > 0.65 ? '|' : null);
        return true;
    }

    function sampleKoi(lx, ly, inst, time, out) {
        if (lx < -128 || lx > 94) return false;
        const swimPhase = time * inst.animSpeed + inst.phase;
        const s = clamp((76 - lx) / 192, 0, 1.08);
        const spineY = Math.sin(s * 4.8 - swimPhase) * (2.5 + 26 * s * s);
        const dy = ly - spineY;
        const ady = Math.abs(dy);

        // Sleek koi torso profile
        let bodyR = 0;
        if (s <= 0.78) {
            if (s < 0.24) {
                bodyR = 5.5 + 17.5 * Math.sin((s / 0.24) * (Math.PI * 0.5));
            } else {
                const t = (s - 0.24) / 0.54;
                bodyR = 23.0 * (1 - 0.76 * Math.pow(t, 1.6));
            }
        }

        // Flowing forked caudal tail fin
        let tailLum = 0;
        if (s > 0.73 && s <= 1.07) {
            const ft = (s - 0.73) / 0.34;
            const spread = 5.5 + ft * 28;
            const notch = s > 0.89 ? (s - 0.89) * 98 : 0;
            if (ady >= notch * 0.5) {
                const finDist = Math.max(0, ady - spread, (notch - ady) * 0.75);
                tailLum = smoothstep(7.5, 0, finDist) * (0.82 - ft * 0.35);
            }
        }

        // Pectoral fins behind gills (s ~ 0.24, lx ~ 30)
        const syPec = Math.sin(0.24 * 4.8 - swimPhase) * 4.0;
        const flutter = Math.sin(swimPhase - 0.9) * 5.0;
        const dPec = distToSegment(lx, Math.abs(ly - syPec), 28, 15, 0 + flutter * 0.3, 44 + flutter);
        const pecLum = smoothstep(11.5, 2.0, dPec) * 0.65;

        // Pelvic fins
        const syPel = Math.sin(0.52 * 4.8 - swimPhase) * 9.5;
        const dPel = distToSegment(lx, Math.abs(ly - syPel), -20, 9, -38, 24);
        const pelLum = smoothstep(7.5, 1.5, dPel) * 0.52;

        const bodyLum = s <= 0.78 ? smoothstep(bodyR + 5.5, Math.max(1.5, bodyR - 3.5), ady) : 0;
        const lum = Math.max(bodyLum, tailLum, pecLum, pelLum);
        if (lum <= 0.03) return false;

        // Organic calico blotch fields (match video's white/red/amber/gold variants)
        const n1 = Math.sin(lx * 0.046 + inst.seed) * Math.cos(dy * 0.062 - inst.seed * 0.7);
        const n2 = Math.cos((lx + dy * 1.1) * 0.042 + inst.seed * 2.1);

        let r, g, b;
        if (inst.variant === 0) {
            // Kohaku / Sanke: ivory white body with bold crimson-red & amber saddle patches
            r = 244; g = 244; b = 242;
            if (n1 > 0.02) { r = 245; g = 130; b = 32; }
            if (n1 > 0.30) { r = 220; g = 52; b = 42; }
            if (n2 > 0.65 && bodyLum > 0.45) { r = 95; g = 88; b = 84; }
        } else if (inst.variant === 1) {
            // Yamabuki / Hi-Utsuri: rich amber-orange & warm gold
            r = 217; g = 119; b = 6;
            if (n1 > 0.1) { r = 245; g = 158; b = 11; }
            if (n2 > 0.38) { r = 251; g = 191; b = 36; }
            if (n1 < -0.35 && bodyLum > 0.4) { r = 180; g = 83; b = 9; }
        } else {
            // Showa calico: white, orange-gold & crimson
            r = 240; g = 236; b = 228;
            if (n2 > -0.05) { r = 234; g = 88; b = 12; }
            if (n1 > 0.34) { r = 239; g = 68; b = 68; }
        }

        // Translucent pale-amber/silver fins
        if (tailLum > bodyLum || pecLum > bodyLum || pelLum > bodyLum) {
            r = lerp(r, 214, 0.45);
            g = lerp(g, 198, 0.45);
            b = lerp(b, 178, 0.45);
        }

        out.lum = lum;
        out.r = r;
        out.g = g;
        out.b = b;
        out.glyphHint = tailLum > bodyLum ? '~' : null;
        return true;
    }

    function sampleJellyfish(lx, ly, inst, time, out) {
        const raw = (time * inst.animSpeed + inst.phase) % (Math.PI * 2);
        const contract = 0.5 + 0.5 * Math.sin(raw - 0.45 * Math.sin(raw));
        const bellRx = 54 - 14 * contract;
        const bellHy = 42 + 11 * contract;

        let bellLum = 0;
        let rimAccent = 0;
        let coreAccent = 0;

        // Domed umbrella bell with carved-out dark inner cavity underneath
        if (lx >= -10 && lx <= bellHy + 8) {
            const u = ly / bellRx;
            const v = clamp((lx + 2) / bellHy, -0.1, 1.5);
            const outerR = Math.hypot(u, Math.max(0, v));

            // Inner hollow cavity under bell dome
            const innerU = ly / (bellRx * 0.72);
            const innerV = clamp((lx + 4) / (bellHy * 0.52), 0, 1.5);
            const innerR = Math.hypot(innerU, innerV);

            if (lx >= -3 && outerR <= 1.12) {
                const dome = smoothstep(1.12, 0.76, outerR);
                const hollowMask = lx < bellHy * 0.45 ? smoothstep(0.45, 0.95, innerR) : 1;
                bellLum = dome * lerp(0.28, 1.0, hollowMask);
                rimAccent = smoothstep(0.68, 0.96, outerR) * smoothstep(1.10, 0.94, outerR);
                const rib = 0.78 + 0.22 * Math.cos(u * Math.PI * 5);
                bellLum *= rib;
                const coreR = Math.hypot(ly / 16, (lx - 14) / 14);
                coreAccent = smoothstep(1.05, 0.2, coreR) * 0.75;
            }
        }

        // Long delicate wavy dotted tentacles (1-cell-wide trailing columns)
        let tentLum = 0;
        if (lx < 4 && lx >= -165) {
            const d = 4 - lx;
            for (let k = -3; k <= 3; k++) {
                const maxLen = 158 - Math.abs(k) * 16;
                if (d > maxLen + 6) continue;
                const baseY = k * (8.5 - 1.5 * contract);
                const wave = Math.sin(d * 0.068 - time * 3.2 + k * 1.1 + inst.phase) * (3.5 + d * 0.065);
                const dist = Math.abs(ly - (baseY + wave));
                const fade = smoothstep(maxLen + 6, 8, d);
                const dotMod = 0.48 + 0.52 * Math.sin(d * 0.34 + k * 1.5);
                const strand = smoothstep(4.2, 0.4, dist) * fade * dotMod * 0.85;
                if (strand > tentLum) tentLum = strand;
            }
        }

        const lum = Math.max(bellLum, tentLum);
        if (lum <= 0.03) return false;

        let r = 217, g = 70, b = 239; // #d946ef magenta
        if (tentLum > bellLum) {
            r = 192; g = 132; b = 252; // Lavender-violet dotted tentacles
        }
        const hi = clamp(Math.max(rimAccent * 0.92, coreAccent * 0.75), 0, 1);
        r = lerp(r, 249, hi);
        g = lerp(g, 168, hi);
        b = lerp(b, 212, hi);

        out.lum = lum;
        out.r = r;
        out.g = g;
        out.b = b;
        out.glyphHint = tentLum > bellLum ? (out.lum < 0.45 ? '.' : ':') : null;
        return true;
    }

    function sampleDragonfly(lx, ly, inst, time, out) {
        const ay = Math.abs(ly);
        const bank = Math.sin(time * 1.3 + inst.phase) * 0.2;
        const wingProj = 1 - 0.14 * Math.abs(bank);

        // Eyes + head + muscular thorax
        const dHead = Math.hypot(lx - 58, ly) / 7.5;
        const dEye = Math.hypot(lx - 60, ay - 6.5) / 5.2;
        const dThorax = ellipseNorm(lx, ly, 34, 0, 18, 9.5, 0);
        const headThoraxLum = Math.max(
            smoothstep(1.25, 0.45, Math.min(dHead, dEye)),
            smoothstep(1.2, 0.55, dThorax)
        );

        // Ultra-slender segmented abdomen (~135px long)
        const dAbd = distToSegment(lx, ly, -118, 0, 22, 0);
        const segBand = 0.65 + 0.35 * Math.cos(lx * 0.34);
        const abdLum = smoothstep(5.5, 0.8, dAbd) * segBand;

        // 4 long, narrow, almost perpendicular shimmering lacy wings
        const wFore = ellipseNorm(lx, ay, 40, 66 * wingProj, 11, 62 * wingProj, -0.14);
        const wHind = ellipseNorm(lx, ay, 16, 56 * wingProj, 12.5, 53 * wingProj, 0.12);
        const wingNorm = Math.min(wFore, wHind);

        const shimmer = 0.76 + 0.24 * Math.sin(time * 22 + inst.phase + lx * 0.08);
        const lace = 0.42 + 0.58 * Math.abs(Math.sin(lx * 0.26) * Math.cos(ay * 0.24));
        const wingRim = smoothstep(0.75, 0.96, wingNorm) * smoothstep(1.1, 0.92, wingNorm);
        const wingLum = smoothstep(1.08, 0.55, wingNorm) * shimmer * Math.max(lace * 0.82, wingRim * 0.85) * 0.72;

        // Signature reddish-amber pterostigma spot on outer leading wingtips & tail tip
        const isWingSpot = Math.hypot(lx - 44, ay - 108 * wingProj) < 11 && wingNorm < 1.08;
        const isTailTip = lx < -104 && abdLum > 0.25;

        const bodyMax = Math.max(headThoraxLum, abdLum);
        const lum = Math.max(bodyMax, wingLum);
        if (lum <= 0.03) return false;

        let r = 16, g = 185, b = 129; // #10b981 emerald
        if (isWingSpot || isTailTip) {
            r = 239; g = 92; b = 68; // Warm coral-red pterostigma & tail accent
        } else if (wingLum > bodyMax) {
            r = 52; g = 211; b = 153;
            if (lace > 0.78) {
                r = 167; g = 243; b = 208;
            }
        } else if (dEye < 1.0 || (abdLum > 0.5 && segBand > 0.88)) {
            r = 110; g = 231; b = 183;
        }

        out.lum = lum;
        out.r = r;
        out.g = g;
        out.b = b;
        out.glyphHint = wingLum > bodyMax && !isWingSpot ? (lace > 0.72 ? '+' : '.') : (abdLum > 0.45 && !isTailTip ? '=' : null);
        return true;
    }

    function sampleFrog(lx, ly, inst, time, out) {
        const ay = Math.abs(ly);
        const cycle = (time * inst.animSpeed + inst.phase) % 1;
        let extend = 0;
        if (cycle < 0.30) {
            extend = Math.sin((cycle / 0.30) * Math.PI * 0.5);
        } else if (cycle < 0.52) {
            extend = 1 - ((cycle - 0.30) / 0.22);
        }

        // Pointed rounded snout + plump torso + prominent eye bumps
        const eHead = ellipseNorm(lx, ly, 24, 0, 19, 17, 0);
        const eTorso = ellipseNorm(lx, ly, -4, 0, 29, 23, 0);
        const dEye = Math.hypot(lx - 29, ay - 14.5) / 6.2;

        const bodyLum = Math.max(
            smoothstep(1.18, 0.62, Math.min(eHead, eTorso)),
            smoothstep(1.25, 0.42, dEye)
        );

        // Front arms
        const dArm1 = distToSegment(lx, ay, 14, 17, 25, 31);
        const dArm2 = distToSegment(lx, ay, 25, 31, 36, 26);
        const armLum = smoothstep(7.2, 1.8, Math.min(dArm1, dArm2)) * 0.86;

        // Articulated hind legs (classic tucked frog crouch <-> full backward swim kick)
        const kneeX = lerp(-8, -52, extend);
        const kneeY = lerp(40, 28, extend);
        const ankleX = lerp(-29, -82, extend);
        const ankleY = lerp(25, 33, extend);
        const toe1X = ankleX - lerp(10, 18, extend);
        const toe1Y = ankleY + 11;
        const toe2X = ankleX - lerp(12, 20, extend);
        const toe2Y = ankleY - 7;

        const dThigh = distToSegment(lx, ay, -22, 15, kneeX, kneeY);
        const dCalf = distToSegment(lx, ay, kneeX, kneeY, ankleX, ankleY);
        const dToe1 = distToSegment(lx, ay, ankleX, ankleY, toe1X, toe1Y);
        const dToe2 = distToSegment(lx, ay, ankleX, ankleY, toe2X, toe2Y);
        const hindLum = Math.max(
            smoothstep(8.5, 2.2, dThigh),
            smoothstep(7.2, 1.8, dCalf),
            smoothstep(5.5, 1.0, Math.min(dToe1, dToe2)) * 0.85
        );

        const lum = Math.max(bodyLum, armLum, hindLum);
        if (lum <= 0.03) return false;

        let r = 34, g = 197, b = 94; // #22c55e vibrant green
        const spot = Math.sin(lx * 0.18 + inst.seed) * Math.cos(ly * 0.2);
        if (eTorso < 0.75 && spot > 0.32) {
            r = 21; g = 128; b = 61; // Moss dorsal markings
        } else if (dEye < 0.95) {
            r = 190; g = 242; b = 100; // Chartreuse eye highlight
        } else if (hindLum > bodyLum || eHead < 0.72) {
            r = 74; g = 222; b = 128;
        }

        out.lum = lum;
        out.r = r;
        out.g = g;
        out.b = b;
        out.glyphHint = dEye < 0.9 ? '0' : null;
        return true;
    }

    function sampleCrane(lx, ly, inst, time, out) {
        const ay = Math.abs(ly);
        const beat = Math.sin(time * inst.animSpeed + inst.phase);
        const wingSpan = 0.74 + 0.26 * Math.cos(beat * 0.95);
        const sweep = -10 - 24 * beat;

        // Streamlined body & tail
        const eBody = ellipseNorm(lx, ly, -4, 0, 31, 11.5, 0);
        const dTail = distToSegment(lx, ly, -26, 0, -45, 0);
        const bodyLum = Math.max(smoothstep(1.18, 0.55, eBody), smoothstep(6.8, 1.8, dTail) * 0.85);

        // Long thin neck extending far forward + small head + pointed beak
        const neckT = clamp((lx - 24) / 60, 0, 1);
        const neckY = Math.sin(neckT * Math.PI * 1.5) * 2.2;
        const neckDist = (lx >= 20 && lx <= 86) ? Math.abs(ly - neckY) : 999;
        const neckLum = smoothstep(5.8, 1.2, neckDist) * 0.92;

        const dHead = Math.hypot(lx - 86, ly) / 6.2;
        const headLum = smoothstep(1.25, 0.45, dHead);

        const dBeak = distToSegment(lx, ly, 90, 0, 112, 0);
        const beakLum = smoothstep(3.8, 0.6, dBeak) * 0.85;

        // Slender trailing legs
        const dLeg = distToSegment(lx, ay, -28, 4, -104, 5.5);
        const legLum = smoothstep(4.2, 0.8, dLeg) * 0.74;

        // Wide sweeping curved glider wings
        const midX = 12 + sweep * 0.36;
        const midY = 56 * wingSpan;
        const tipX = -22 + sweep * 0.85;
        const tipY = 114 * wingSpan;

        const dWingIn = distToSegment(lx, ay, 8, 6, midX, midY);
        const dWingOut = distToSegment(lx, ay, midX, midY, tipX, tipY);
        const wingInLum = smoothstep(16.5, 3.8, dWingIn);
        const wingOutLum = smoothstep(9.8, 1.8, dWingOut);
        const wingLum = Math.max(wingInLum, wingOutLum);

        const lum = Math.max(bodyLum, neckLum, headLum, beakLum, legLum, wingLum);
        if (lum <= 0.03) return false;

        let r = 229, g = 231, b = 235; // #e5e7eb silver-white
        const isCrown = Math.hypot(lx - 85, ly) < 6.0 && headLum > 0.35;
        const isBeakTip = lx > 96 && beakLum > 0.3;

        if (isCrown) {
            r = 239; g = 68; b = 68; // Signature red crane crown
        } else if (isBeakTip) {
            r = 252; g = 165; b = 165;
        } else if ((wingOutLum > wingInLum && ay > 78 * wingSpan) || (legLum > bodyLum && legLum > wingLum)) {
            r = 156; g = 163; b = 175; // Slate-silver wingtips & trailing legs
        }

        out.lum = lum;
        out.r = r;
        out.g = g;
        out.b = b;
        out.glyphHint = legLum > 0.3 && legLum >= wingLum ? '-' : null;
        return true;
    }

    function sampleCrab(lx, ly, inst, time, out) {
        const ay = Math.abs(ly);

        // Wide rounded coral carapace
        const eShell = ellipseNorm(lx, ly, 0, 0, 24, 38, 0);
        const shellLum = smoothstep(1.18, 0.58, eShell);

        // Eyestalks
        const dEye = Math.hypot(lx - 26, ay - 12) / 4.2;
        const eyeLum = smoothstep(1.3, 0.45, dEye);

        // Curved snapping pincer claws arcing forward
        const open = 0.20 + 0.80 * (0.5 + 0.5 * Math.sin(time * 4.4 + inst.phase));
        const dArm1 = distToSegment(lx, ay, 14, 28, 36, 42);
        const dArm2 = distToSegment(lx, ay, 36, 42, 46, 31);
        const dClawIn = distToSegment(lx, ay, 46, 31, 60, 23 - 6 * open);
        const dClawOut = distToSegment(lx, ay, 46, 31, 58, 35 + 5 * open);
        const pincerLum = Math.max(
            smoothstep(6.8, 1.8, dArm1),
            smoothstep(6.5, 1.6, dArm2),
            smoothstep(5.4, 1.2, Math.min(dClawIn, dClawOut))
        );

        // 3 distinct articulated walking legs on each side scuttling sideways
        let legLum = 0;
        const sideSign = ly >= 0 ? 1 : -1;
        for (let i = 0; i < 3; i++) {
            const anchorX = 5 - i * 11;
            const stride = Math.sin(time * inst.legFreq + i * 2.1 + (sideSign > 0 ? 0 : Math.PI) + inst.phase) * 9.5;
            const kneeX = anchorX + stride * 0.4;
            const footX = anchorX - 9 + stride;
            const dSeg1 = distToSegment(lx, ay, anchorX, 33, kneeX, 55);
            const dSeg2 = distToSegment(lx, ay, kneeX, 55, footX, 78);
            const l = smoothstep(5.8, 1.2, Math.min(dSeg1, dSeg2)) * 0.9;
            if (l > legLum) legLum = l;
        }

        const lum = Math.max(shellLum, eyeLum, pincerLum, legLum);
        if (lum <= 0.03) return false;

        let r = 220, g = 70, b = 52; // Terracotta/coral red-orange
        if (pincerLum > shellLum) {
            r = 249; g = 115; b = 22;
            if (Math.min(dClawIn, dClawOut) < 3.5) {
                r = 253; g = 186; b = 116;
            }
        } else if (eyeLum > shellLum) {
            r = 254; g = 215; b = 170;
        } else if (legLum > shellLum) {
            r = 234; g = 88; b = 62;
        } else if (eShell < 0.62) {
            r = 249; g = 115; b = 22;
        }

        out.lum = lum;
        out.r = r;
        out.g = g;
        out.b = b;
        out.glyphHint = eyeLum > 0.6 ? 'o' : null;
        return true;
    }

    const SAMPLERS = {
        butterfly: sampleButterfly,
        koi: sampleKoi,
        jellyfish: sampleJellyfish,
        dragonfly: sampleDragonfly,
        frog: sampleFrog,
        crane: sampleCrane,
        crab: sampleCrab
    };

    const CREATURE_EXTENTS = {
        butterfly: { hx: 82, hy: 96 },
        koi: { hx: 132, hy: 56 },
        jellyfish: { hx: 170, hy: 62 },
        dragonfly: { hx: 130, hy: 136 },
        frog: { hx: 108, hy: 68 },
        crane: { hx: 120, hy: 126 },
        crab: { hx: 72, hy: 92 }
    };

    // ---------- AmbientBackground Controller ----------
    class AmbientBackground {
        constructor(options = {}) {
            this.canvas = options.canvas || null;
            this.ctx = null;
            this.gridCache = null;
            this.gridCtx = null;
            this.width = 0;
            this.height = 0;
            this.dpr = 1;
            this.cols = 0;
            this.rows = 0;

            // Current frame sparse accumulator + persistent trailing wake buffers
            this.stamp = 1;
            this.stampBuf = new Uint32Array(0);
            this.lumBuf = new Float32Array(0);
            this.rBuf = new Float32Array(0);
            this.gBuf = new Float32Array(0);
            this.bBuf = new Float32Array(0);
            this.hintBuf = [];
            this.activeCells = [];

            // Subtle trailing motion wake buffer
            this.trailLumBuf = new Float32Array(0);
            this.trailRBuf = new Float32Array(0);
            this.trailGBuf = new Float32Array(0);
            this.trailBBuf = new Float32Array(0);
            this.trailIndices = [];

            this.instances = [];
            this.rafId = null;
            this.running = false;
            this.lastTimestamp = 0;
            this.elapsed = 0;
            this.lastDrawTime = 0;
            this.transitionTimer = null;
            this.isMobile = false;

            // Optional boundary selector so animation appears strictly below a section (e.g. .marquee)
            this.clipAfterSelector = options.clipAfterSelector ||
                (document.body && document.body.getAttribute('data-ambient-after')) ||
                null;
            this.clipAfterEl = null;
            this._lastClipTop = 0;

            this.theme = this._resolveInitialTheme(options.defaultTheme);

            this._onResize = this._handleResize.bind(this);
            this._onScroll = () => this._syncClipBoundary(true);
            this._onVisibilityChange = this._handleVisibilityChange.bind(this);
            this._onMotionChange = this._handleMotionChange.bind(this);
            this._tick = this._loop.bind(this);

            this._init();
        }

        _resolveInitialTheme(fallbackTheme) {
            try {
                const saved = localStorage.getItem(STORAGE_KEY);
                if (saved && VALID_IDS.has(saved)) {
                    return saved;
                }
            } catch (e) {}
            if (this._prefersReducedMotion()) {
                return 'off';
            }
            return fallbackTheme && VALID_IDS.has(fallbackTheme) ? fallbackTheme : 'butterfly';
        }

        _prefersReducedMotion() {
            return typeof global.matchMedia === 'function' &&
                global.matchMedia('(prefers-reduced-motion: reduce)').matches;
        }

        _init() {
            if (!document || !document.body) return;
            if (!this.canvas) {
                const existing = document.getElementById('ambient-bg-canvas');
                if (existing) {
                    this.canvas = existing;
                } else {
                    this.canvas = document.createElement('canvas');
                    this.canvas.id = 'ambient-bg-canvas';
                    this.canvas.setAttribute('aria-hidden', 'true');
                    document.body.insertBefore(this.canvas, document.body.firstChild);
                }
            }

            if (this.clipAfterSelector) {
                this.clipAfterEl = document.querySelector(this.clipAfterSelector);
            }

            Object.assign(this.canvas.style, {
                position: 'fixed',
                inset: '0',
                width: '100%',
                height: '100%',
                pointerEvents: 'none',
                zIndex: '0',
                opacity: this.theme === 'off' ? '0' : '1',
                transition: `opacity ${TRANSITION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
            });

            this.ctx = this.canvas.getContext('2d', { alpha: true });
            this.gridCache = document.createElement('canvas');
            this.gridCtx = this.gridCache.getContext('2d');

            this._handleResize();

            global.addEventListener('resize', this._onResize, { passive: true });
            global.addEventListener('scroll', this._onScroll, { passive: true });
            document.addEventListener('visibilitychange', this._onVisibilityChange);
            if (typeof global.matchMedia === 'function') {
                const mq = global.matchMedia('(prefers-reduced-motion: reduce)');
                if (typeof mq.addEventListener === 'function') {
                    mq.addEventListener('change', this._onMotionChange);
                }
            }

            if (this.theme !== 'off') {
                this._spawnScene(this.theme);
                this._renderFrame(this.elapsed, 0);
                if (document.visibilityState !== 'hidden') {
                    this._startLoop();
                }
            } else {
                this._clearCanvas();
            }

            this._emitChange();
        }

        _handleMotionChange(e) {
            try {
                if (localStorage.getItem(STORAGE_KEY)) return;
            } catch (err) {}
            if (e.matches && this.theme !== 'off') {
                this.setTheme('off', { persist: false });
            }
        }

        _handleResize() {
            const w = Math.max(1, global.innerWidth || document.documentElement.clientWidth || 1024);
            const h = Math.max(1, global.innerHeight || document.documentElement.clientHeight || 768);
            const dpr = Math.min(global.devicePixelRatio || 1, DPR_CAP);
            const prevW = this.width;
            const prevH = this.height;

            this.width = w;
            this.height = h;
            this.dpr = dpr;
            this.isMobile = w < 768;

            this.canvas.width = Math.round(w * dpr);
            this.canvas.height = Math.round(h * dpr);
            this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            this.cols = Math.ceil(w / CELL_SIZE) + 1;
            this.rows = Math.ceil(h / CELL_SIZE) + 1;
            const totalCells = this.cols * this.rows;

            if (this.stampBuf.length < totalCells) {
                this.stampBuf = new Uint32Array(totalCells);
                this.lumBuf = new Float32Array(totalCells);
                this.rBuf = new Float32Array(totalCells);
                this.gBuf = new Float32Array(totalCells);
                this.bBuf = new Float32Array(totalCells);
                this.hintBuf = new Array(totalCells);

                this.trailLumBuf = new Float32Array(totalCells);
                this.trailRBuf = new Float32Array(totalCells);
                this.trailGBuf = new Float32Array(totalCells);
                this.trailBBuf = new Float32Array(totalCells);
            }
            this._resetTrail();
            this._rebuildGridCache();

            if (prevW > 0 && prevH > 0 && this.instances.length) {
                const sx = w / prevW;
                const sy = h / prevH;
                for (let i = 0; i < this.instances.length; i++) {
                    this.instances[i].x *= sx;
                    this.instances[i].y *= sy;
                }
            }
        }

        _resetTrail() {
            this.trailLumBuf.fill(0);
            this.trailIndices.length = 0;
        }

        _rebuildGridCache() {
            const w = this.width;
            const h = this.height;
            const dpr = this.dpr;
            this.gridCache.width = Math.round(w * dpr);
            this.gridCache.height = Math.round(h * dpr);
            const gctx = this.gridCtx;
            gctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            // Deep matte dark base
            gctx.fillStyle = '#09090b';
            gctx.fillRect(0, 0, w, h);

            // Crisp uniform 10px square matrix gridlines
            gctx.strokeStyle = 'rgba(255, 255, 255, 0.032)';
            gctx.lineWidth = 1;
            gctx.beginPath();
            for (let x = 0.5; x <= w; x += CELL_SIZE) {
                gctx.moveTo(x, 0);
                gctx.lineTo(x, h);
            }
            for (let y = 0.5; y <= h; y += CELL_SIZE) {
                gctx.moveTo(0, y);
                gctx.lineTo(w, y);
            }
            gctx.stroke();
        }

        _getClipTop() {
            if (!this.clipAfterEl && this.clipAfterSelector) {
                this.clipAfterEl = document.querySelector(this.clipAfterSelector);
            }
            if (!this.clipAfterEl) return 0;
            const rect = this.clipAfterEl.getBoundingClientRect();
            return clamp(Math.ceil(rect.bottom), 0, this.height);
        }

        _syncClipBoundary(redrawIfExpanded) {
            if (!this.canvas || !this.clipAfterSelector) return 0;
            const clipTop = this._getClipTop();
            this.canvas.style.clipPath = clipTop > 0 ? `inset(${clipTop}px 0 0 0)` : 'none';
            if (redrawIfExpanded && clipTop < this._lastClipTop && this.theme !== 'off') {
                this._renderFrame(this.elapsed, 0);
            }
            this._lastClipTop = clipTop;
            return clipTop;
        }

        _handleVisibilityChange() {
            if (document.visibilityState === 'hidden') {
                this._stopLoop();
            } else if (this.theme !== 'off') {
                this.lastTimestamp = 0;
                this._startLoop();
            }
        }

        _spawnScene(themeId) {
            this.instances = [];
            this._resetTrail();
            if (themeId === 'off' || !SAMPLERS[themeId]) return;

            const area = this.width * this.height;
            const count = clamp(Math.round(area / 115000), 8, 14);
            const craneBaseAngle = -0.46; // Graceful NE diagonal formation

            for (let i = 0; i < count; i++) {
                const depthT = count > 1 ? i / (count - 1) : 0.5;
                const scale = clamp(lerp(0.45, 1.2, depthT) + randRange(-0.07, 0.07), 0.45, 1.2);
                const opacity = clamp(lerp(0.38, 0.96, (scale - 0.45) / 0.75), 0.36, 0.96);

                let heading = randRange(0, Math.PI * 2);
                let speed = randRange(26, 52) * (0.65 + scale * 0.45);
                let animSpeed = randRange(2.4, 4.2);
                let facingAngle = heading;
                let scuttleDir = Math.random() > 0.5 ? 1 : -1;

                if (themeId === 'butterfly') {
                    speed = randRange(28, 54) * (0.65 + scale * 0.45);
                    animSpeed = randRange(3.6, 5.4);
                } else if (themeId === 'koi') {
                    speed = randRange(32, 58) * (0.7 + scale * 0.45);
                    animSpeed = randRange(3.8, 5.4);
                } else if (themeId === 'jellyfish') {
                    heading = -Math.PI * 0.5 + randRange(-0.55, 0.55);
                    speed = randRange(20, 38) * (0.7 + scale * 0.4);
                    animSpeed = randRange(1.4, 2.2);
                } else if (themeId === 'dragonfly') {
                    speed = randRange(50, 86) * (0.7 + scale * 0.45);
                    animSpeed = randRange(5.0, 7.0);
                } else if (themeId === 'frog') {
                    speed = randRange(38, 62) * (0.7 + scale * 0.45);
                    animSpeed = randRange(0.48, 0.72);
                } else if (themeId === 'crane') {
                    heading = craneBaseAngle + randRange(-0.14, 0.14);
                    speed = randRange(42, 66) * (0.75 + scale * 0.4);
                    animSpeed = randRange(2.0, 2.8);
                } else if (themeId === 'crab') {
                    facingAngle = -Math.PI * 0.5 + randRange(-0.35, 0.35);
                    heading = facingAngle + scuttleDir * Math.PI * 0.5;
                    speed = randRange(30, 54) * (0.7 + scale * 0.4);
                    animSpeed = randRange(7.5, 11.5);
                }

                this.instances.push({
                    x: randRange(0, this.width),
                    y: randRange(0, this.height),
                    heading,
                    facingAngle,
                    scuttleDir,
                    scuttleTimer: randRange(2.5, 7.5),
                    speed,
                    scale,
                    opacity,
                    animSpeed,
                    legFreq: randRange(8.5, 12.5),
                    phase: randRange(0, Math.PI * 2),
                    turnFreq: randRange(0.35, 0.85),
                    turnAmp: randRange(0.28, 0.68),
                    seed: randRange(0, 100),
                    variant: i % 3,
                    boundRadius: 165 * scale
                });
            }

            // Back-to-front parallax ordering
            this.instances.sort((a, b) => a.scale - b.scale);
        }

        _updateCreatures(dt, time) {
            const w = this.width;
            const h = this.height;

            for (let i = 0; i < this.instances.length; i++) {
                const inst = this.instances[i];
                let stepSpeed = inst.speed;

                if (this.theme === 'butterfly') {
                    inst.heading += Math.sin(time * inst.turnFreq + inst.phase) * inst.turnAmp * dt;
                    inst.y += Math.sin(time * 2.0 + inst.phase) * 5.0 * dt;
                } else if (this.theme === 'koi') {
                    inst.heading += Math.sin(time * inst.turnFreq * 0.72 + inst.phase) * inst.turnAmp * 0.85 * dt;
                } else if (this.theme === 'jellyfish') {
                    const raw = (time * inst.animSpeed + inst.phase) % (Math.PI * 2);
                    const pulse = Math.pow(0.5 + 0.5 * Math.sin(raw - 0.45 * Math.sin(raw)), 1.3);
                    stepSpeed = inst.speed * (0.42 + 1.25 * pulse);
                    inst.heading += Math.sin(time * 0.4 + inst.phase) * 0.14 * dt;
                } else if (this.theme === 'dragonfly') {
                    const dartCycle = (time * 0.52 + inst.phase * 0.37) % 1;
                    if (dartCycle < 0.25) {
                        const burst = Math.sin((dartCycle / 0.25) * Math.PI);
                        stepSpeed = inst.speed * (0.95 + 1.2 * burst);
                    } else if (dartCycle > 0.72 && dartCycle < 0.76) {
                        inst.heading += Math.sin(inst.phase + time) * 1.3 * dt;
                    }
                    inst.heading += Math.sin(time * 0.8 + inst.phase) * 0.24 * dt;
                } else if (this.theme === 'frog') {
                    const cycle = (time * inst.animSpeed + inst.phase) % 1;
                    if (cycle < 0.30) {
                        stepSpeed = inst.speed * (0.35 + 1.65 * Math.sin((cycle / 0.30) * Math.PI));
                    } else if (cycle < 0.54) {
                        const t = (cycle - 0.30) / 0.24;
                        stepSpeed = inst.speed * lerp(0.9, 0.18, t);
                    } else {
                        stepSpeed = inst.speed * 0.08;
                    }
                    inst.heading += Math.sin(time * 0.45 + inst.phase) * 0.18 * dt;
                } else if (this.theme === 'crane') {
                    inst.heading += Math.sin(time * 0.28 + inst.phase) * 0.05 * dt;
                } else if (this.theme === 'crab') {
                    inst.scuttleTimer -= dt;
                    if (inst.scuttleTimer <= 0) {
                        inst.scuttleDir *= -1;
                        inst.scuttleTimer = randRange(3.2, 8.2);
                    }
                    inst.facingAngle += Math.sin(time * 0.5 + inst.phase) * 0.08 * dt;
                    inst.heading = inst.facingAngle + inst.scuttleDir * Math.PI * 0.5;
                    stepSpeed = inst.speed * (0.72 + 0.28 * Math.abs(Math.sin(time * 1.6 + inst.phase)));
                }

                inst.x = wrapCoord(inst.x + Math.cos(inst.heading) * stepSpeed * dt, w);
                inst.y = wrapCoord(inst.y + Math.sin(inst.heading) * stepSpeed * dt, h);
            }
        }

        _renderFrame(time, dt) {
            const ctx = this.ctx;
            const w = this.width;
            const h = this.height;
            const sampler = SAMPLERS[this.theme];
            if (!ctx || !sampler) return;

            const clipTop = this._syncClipBoundary();

            // Clear above boundary (keeps main Hero + Marquee 100% unobstructed)
            if (clipTop > 0) {
                ctx.clearRect(0, 0, w, clipTop);
            }
            if (clipTop >= h) {
                return;
            }

            ctx.save();
            if (clipTop > 0) {
                ctx.beginPath();
                ctx.rect(0, clipTop, w, h - clipTop);
                ctx.clip();
            }

            // 1. Blit crisp pre-rendered dark matrix grid
            ctx.drawImage(this.gridCache, 0, 0, w, h);

            // 2. Decay persistent motion-wake trail cells
            const decay = dt > 0 ? Math.pow(0.015, dt) : 0; // fades rapidly in ~0.22s
            if (this.trailIndices.length) {
                let writePtr = 0;
                for (let i = 0; i < this.trailIndices.length; i++) {
                    const idx = this.trailIndices[i];
                    const nextLum = this.trailLumBuf[idx] * decay;
                    if (nextLum > 0.035) {
                        this.trailLumBuf[idx] = nextLum;
                        this.trailIndices[writePtr++] = idx;
                    } else {
                        this.trailLumBuf[idx] = 0;
                    }
                }
                this.trailIndices.length = writePtr;
            }

            // 3. Rasterize current creatures onto discrete grid buffer
            this.stamp = (this.stamp + 1) >>> 0;
            if (this.stamp === 0) {
                this.stampBuf.fill(0);
                this.stamp = 1;
            }
            const stamp = this.stamp;
            this.activeCells.length = 0;

            const sampleOut = { lum: 0, r: 0, g: 0, b: 0, glyphHint: null };
            const cols = this.cols;
            const rows = this.rows;
            const minVisibleRow = clipTop > 0 ? Math.max(0, Math.floor(clipTop / CELL_SIZE)) : 0;

            const ext = CREATURE_EXTENTS[this.theme] || { hx: 140, hy: 140 };
            for (let i = 0; i < this.instances.length; i++) {
                const inst = this.instances[i];
                const orient = this.theme === 'crab' ? inst.facingAngle : inst.heading;
                const cosH = Math.cos(-orient);
                const sinH = Math.sin(-orient);
                const invScale = 1 / inst.scale;
                const rx = (Math.abs(cosH) * ext.hx + Math.abs(sinH) * ext.hy) * inst.scale + CELL_SIZE;
                const ry = (Math.abs(sinH) * ext.hx + Math.abs(cosH) * ext.hy) * inst.scale + CELL_SIZE;
                const stepLx = cosH * invScale * CELL_SIZE;
                const stepLy = sinH * invScale * CELL_SIZE;

                const oxList = [0];
                if (inst.x < rx) oxList.push(w);
                else if (inst.x > w - rx) oxList.push(-w);

                const oyList = [0];
                if (inst.y < ry) oyList.push(h);
                else if (inst.y > h - ry) oyList.push(-h);

                for (let oxIdx = 0; oxIdx < oxList.length; oxIdx++) {
                    for (let oyIdx = 0; oyIdx < oyList.length; oyIdx++) {
                        const cxCenter = inst.x + oxList[oxIdx];
                        const cyCenter = inst.y + oyList[oyIdx];

                        const cMin = Math.max(0, Math.floor((cxCenter - rx) / CELL_SIZE));
                        const cMax = Math.min(cols - 1, Math.ceil((cxCenter + rx) / CELL_SIZE));
                        const rMin = Math.max(minVisibleRow, Math.floor((cyCenter - ry) / CELL_SIZE));
                        const rMax = Math.min(rows - 1, Math.ceil((cyCenter + ry) / CELL_SIZE));

                        if (rMin > rMax || cMin > cMax) continue;

                        const startPx = cMin * CELL_SIZE + CELL_SIZE * 0.5 - cxCenter;
                        for (let row = rMin; row <= rMax; row++) {
                            const dy = row * CELL_SIZE + CELL_SIZE * 0.5 - cyCenter;
                            const rowBase = row * cols;
                            let lx = (startPx * cosH - dy * sinH) * invScale;
                            let ly = (startPx * sinH + dy * cosH) * invScale;

                            for (let col = cMin; col <= cMax; col++, lx += stepLx, ly += stepLy) {

                                if (!sampler(lx, ly, inst, time, sampleOut)) continue;

                                const cellLum = sampleOut.lum * inst.opacity;
                                if (cellLum <= 0.03) continue;

                                const idx = rowBase + col;
                                if (this.stampBuf[idx] !== stamp) {
                                    this.stampBuf[idx] = stamp;
                                    this.lumBuf[idx] = cellLum;
                                    this.rBuf[idx] = sampleOut.r;
                                    this.gBuf[idx] = sampleOut.g;
                                    this.bBuf[idx] = sampleOut.b;
                                    this.hintBuf[idx] = sampleOut.glyphHint;
                                    this.activeCells.push(idx);
                                } else if (cellLum > this.lumBuf[idx]) {
                                    // Foreground/brighter instance takes visual priority cleanly
                                    this.lumBuf[idx] = Math.min(1, cellLum + this.lumBuf[idx] * 0.18);
                                    this.rBuf[idx] = sampleOut.r;
                                    this.gBuf[idx] = sampleOut.g;
                                    this.bBuf[idx] = sampleOut.b;
                                    this.hintBuf[idx] = sampleOut.glyphHint;
                                }

                                // Seed subtle decaying trail behind high-luminance body cells
                                const wakeTarget = cellLum * 0.24;
                                if (wakeTarget > this.trailLumBuf[idx]) {
                                    if (this.trailLumBuf[idx] === 0) {
                                        this.trailIndices.push(idx);
                                    }
                                    this.trailLumBuf[idx] = wakeTarget;
                                    this.trailRBuf[idx] = sampleOut.r;
                                    this.trailGBuf[idx] = sampleOut.g;
                                    this.trailBBuf[idx] = sampleOut.b;
                                }
                            }
                        }
                    }
                }
            }

            // 4. Draw subtle faded trail cells first, then crisp creature cells
            const innerSize = CELL_SIZE - 1;
            const halfCell = CELL_SIZE * 0.5;
            ctx.font = '600 8px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            for (let i = 0; i < this.trailIndices.length; i++) {
                const idx = this.trailIndices[i];
                if (this.stampBuf[idx] === stamp) continue; // Current creature cell draws over trail
                const row = (idx / cols) | 0;
                if (row < minVisibleRow) continue;
                const col = idx % cols;
                const tLum = this.trailLumBuf[idx];
                const r = Math.round(this.trailRBuf[idx]);
                const g = Math.round(this.trailGBuf[idx]);
                const b = Math.round(this.trailBBuf[idx]);

                const x = col * CELL_SIZE + 0.5;
                const y = row * CELL_SIZE + 0.5;
                ctx.fillStyle = `rgba(${r},${g},${b},${(tLum * 0.38).toFixed(3)})`;
                ctx.fillRect(x, y, innerSize, innerSize);

                const glyph = tLum > 0.14 ? ':' : '.';
                ctx.fillStyle = `rgba(${r},${g},${b},${clamp(tLum * 1.8, 0.14, 0.42).toFixed(3)})`;
                ctx.fillText(glyph, col * CELL_SIZE + halfCell, row * CELL_SIZE + halfCell + 0.4);
            }

            for (let i = 0; i < this.activeCells.length; i++) {
                const idx = this.activeCells[i];
                const lum = clamp(this.lumBuf[idx], 0, 1);
                const r = Math.round(this.rBuf[idx]);
                const g = Math.round(this.gBuf[idx]);
                const b = Math.round(this.bBuf[idx]);
                const col = idx % cols;
                const row = (idx / cols) | 0;
                const x = col * CELL_SIZE + 0.5;
                const y = row * CELL_SIZE + 0.5;

                // Subtle tinted background fill inside the discrete grid cell
                const bgAlpha = 0.06 + lum * 0.60;
                ctx.fillStyle = `rgba(${r},${g},${b},${bgAlpha.toFixed(3)})`;
                ctx.fillRect(x, y, innerSize, innerSize);

                // Crisp ASCII/numeric glyph scaled by cell luminance
                if (lum > 0.05) {
                    const glyphIdx = Math.min(GLYPHS.length - 1, Math.floor(lum * GLYPHS.length));
                    const glyph = this.hintBuf[idx] && lum < 0.72 ? this.hintBuf[idx] : GLYPHS[glyphIdx];

                    const boost = 0.38 + lum * 0.56;
                    const tr = Math.round(lerp(r, 255, boost));
                    const tg = Math.round(lerp(g, 255, boost));
                    const tb = Math.round(lerp(b, 255, boost));
                    const textAlpha = clamp(0.28 + lum * 0.70, 0.28, 0.98);

                    ctx.fillStyle = `rgba(${tr},${tg},${tb},${textAlpha.toFixed(3)})`;
                    ctx.fillText(glyph, col * CELL_SIZE + halfCell, row * CELL_SIZE + halfCell + 0.4);
                }
            }

            ctx.restore();
        }

        _clearCanvas() {
            if (!this.ctx) return;
            this.ctx.clearRect(0, 0, this.width, this.height);
        }

        _startLoop() {
            if (this.running || this.theme === 'off') return;
            this.running = true;
            this.lastTimestamp = 0;
            this.lastDrawTime = 0;
            this.rafId = global.requestAnimationFrame(this._tick);
        }

        _stopLoop() {
            this.running = false;
            if (this.rafId !== null) {
                global.cancelAnimationFrame(this.rafId);
                this.rafId = null;
            }
        }

        _loop(timestamp) {
            if (!this.running) return;
            this.rafId = global.requestAnimationFrame(this._tick);

            const minFrameMs = this.isMobile ? 31 : 15;
            if (this.lastDrawTime && (timestamp - this.lastDrawTime) < minFrameMs) {
                return;
            }
            this.lastDrawTime = timestamp;

            if (!this.lastTimestamp) this.lastTimestamp = timestamp;
            const dt = Math.min(0.05, Math.max(0.001, (timestamp - this.lastTimestamp) * 0.001));
            this.lastTimestamp = timestamp;
            this.elapsed += dt;

            this._updateCreatures(dt, this.elapsed);
            this._renderFrame(this.elapsed, dt);
        }

        getTheme() {
            return this.theme;
        }

        getThemes() {
            return THEMES.slice();
        }

        setTheme(nextTheme, options = {}) {
            if (!VALID_IDS.has(nextTheme)) return;
            const persist = options.persist !== false;

            if (persist) {
                try {
                    localStorage.setItem(STORAGE_KEY, nextTheme);
                } catch (e) {}
            }

            if (nextTheme === this.theme && !this.transitionTimer && ((nextTheme === 'off' && !this.running) || (nextTheme !== 'off' && this.running))) {
                this._emitChange();
                return;
            }

            if (this.transitionTimer) {
                clearTimeout(this.transitionTimer);
                this.transitionTimer = null;
            }

            this.theme = nextTheme;
            this._emitChange();

            if (this.canvas) {
                this.canvas.style.opacity = '0';
            }

            this.transitionTimer = setTimeout(() => {
                this.transitionTimer = null;
                if (this.theme === 'off') {
                    this._stopLoop();
                    this.instances = [];
                    this._resetTrail();
                    this._clearCanvas();
                    if (this.canvas) this.canvas.style.opacity = '0';
                } else {
                    this._spawnScene(this.theme);
                    this._renderFrame(this.elapsed, 0);
                    if (this.canvas) this.canvas.style.opacity = '1';
                    if (document.visibilityState !== 'hidden') {
                        this._startLoop();
                    }
                }
            }, TRANSITION_MS);
        }

        _emitChange() {
            try {
                document.documentElement.setAttribute('data-ambient-bg', this.theme);
                global.dispatchEvent(new CustomEvent('nexus:bg-theme-change', {
                    detail: { theme: this.theme }
                }));
            } catch (e) {}
        }

        destroy() {
            this._stopLoop();
            if (this.transitionTimer) clearTimeout(this.transitionTimer);
            global.removeEventListener('resize', this._onResize);
            global.removeEventListener('scroll', this._onScroll);
            document.removeEventListener('visibilitychange', this._onVisibilityChange);
            if (this.canvas && this.canvas.parentNode) {
                this.canvas.parentNode.removeChild(this.canvas);
            }
        }
    }

    function boot() {
        if (!global.nexusAmbientBg) {
            global.nexusAmbientBg = new AmbientBackground();
        }
    }

    global.AmbientBackground = AmbientBackground;
    global.NEXUS_BG_THEMES = THEMES;
    global.NEXUS_BG_STORAGE_KEY = STORAGE_KEY;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})(window);
