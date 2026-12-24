"""Color for faded slides, in density space.

Slide dyes fade one layer at a time, so a gray subject drifts to a different color in the shadows, the
mids and the highlights. `fit` estimates that drift as a "neutral axis": what a gray looks like in this
scan at three depths, as red and blue density relative to green. `apply` bends each channel by one smooth
curve so the axis is gray again, then sets a black and white point. Nothing here is local, so no detail
can be added.
"""
import numpy as np

EPS = 0.0015  # keeps 8-bit shadows from exploding in log space
# rows: shadow, mid, highlight. Columns: red minus green, blue minus green, in density.
ZERO = np.zeros((3, 2))
MAX_SLOPE = {0: 2.2, 1: 1.9, 2: 2.6}

M1 = np.array([[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566],
               [.0883024619, .2817188376, .6299787005]], np.float32)
M2 = np.array([[.2104542553, .7936177850, -.0040720468], [1.9779984951, -2.4285922050, .4505937099],
               [.0259040371, .7827717662, -.8086757660]], np.float32)
LUMA = np.array([.2126, .7152, .0722], np.float32)


def to_linear(rgb8):
    x = np.asarray(rgb8, np.float32) / 255
    return np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4).astype(np.float32)


def to_srgb(lin):
    lin = np.clip(lin, 0, 1)
    return np.where(lin <= .0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - .055).astype(np.float32)


def density(lin):
    return -np.log10(lin + EPS) + np.log10(1 + EPS)


def undensity(d):
    return (10 ** (-d)) * (1 + EPS) - EPS


def oklab(lin):
    return np.cbrt(np.clip(lin, 0, None) @ M1.T) @ M2.T


def hue_chroma(lab):
    return np.degrees(np.arctan2(lab[..., 2], lab[..., 1])) % 360, np.hypot(lab[..., 1], lab[..., 2])


def zones(d):
    """Mean density of this frame's shadows, mids and highlights, kept apart so the curves stay gentle."""
    m = d.reshape(-1, 3).mean(1)
    hi, mid, sh = np.percentile(m, [3, 50, 98.5])
    hi = min(hi, .25)
    sh = max(sh, hi + .9)
    mid = np.clip(mid, hi + .28 * (sh - hi), hi + .6 * (sh - hi))
    return np.array([sh, mid, hi])


def offsets(axis):
    """Per-zone channel offsets that average to zero in luminance, so color moves and brightness doesn't."""
    a = np.asarray(axis, float)
    full = np.stack([a[:, 0], np.zeros(3), a[:, 1]], 1)
    return full - (full @ np.array([.3, .6, .1]))[:, None]


GRID = np.linspace(0, 3.2, 129)


def curves(axis, z):
    """One monotone curve per channel, sampled on GRID: faded density in, corrected density out."""
    off, out = offsets(axis), []
    for c in range(3):
        y = z[::-1].copy()                       # highlight, mid, shadow
        x = y + off[::-1, c]
        x[1] = max(x[1], x[0] + .08); x[2] = max(x[2], x[1] + .08)
        s = np.diff(y) / np.diff(x)
        s = np.clip(s, .45, MAX_SLOPE[c])
        y = np.array([y[0], y[0] + s[0] * (x[1] - x[0]), y[0] + s[0] * (x[1] - x[0]) + s[1] * (x[2] - x[1])])
        mid = 2 * s[0] * s[1] / (s[0] + s[1])
        t = np.array([s[0], mid, s[1]])
        g = np.empty_like(GRID)
        lo, hi = GRID < x[0], GRID > x[2]
        # above the lightest gray, close in on pure white so clipped highlights stay white
        g[lo] = GRID[lo] * (y[0] / x[0]) if x[0] > .02 else y[0] + (GRID[lo] - x[0]) * t[0]
        g[hi] = y[2] + (GRID[hi] - x[2]) * min(t[2], 1.6)
        for k in (0, 1):
            m = (GRID >= x[k]) & (GRID <= x[k + 1])
            h = x[k + 1] - x[k]; u = (GRID[m] - x[k]) / h
            g[m] = ((2*u**3 - 3*u**2 + 1) * y[k] + (u**3 - 2*u**2 + u) * h * t[k]
                    + (-2*u**3 + 3*u**2) * y[k+1] + (u**3 - u**2) * h * t[k+1])
        out.append(np.maximum(g, 0))
    return out


def bend(d, cs):
    return np.stack([np.interp(d[..., c], GRID, cs[c]) for c in range(3)], -1).astype(np.float32)


# ---------------------------------------------------------------- estimating the axis

def _cap(x, m=4.0):
    return np.minimum(x, m)


def skin_cost(lab):
    h, c = hue_chroma(lab)
    h = (h + 180) % 360 - 180
    off = np.maximum(np.maximum(40 - h, h - 64), 0) / 14
    thin, thick = np.maximum(.045 - c, 0) / .02, np.maximum(c - .125, 0) / .03
    return float(_cap(off * np.minimum(c / .04, 1), 5) ** 1.5 + thin ** 2 + thick ** 2)


def energy(axis, s, prior=None, prior_w=0.0):
    """How unnatural the frame looks under this correction. Lower is better."""
    lin = np.clip(undensity(bend(s["d"], curves(axis, s["z"]))), 0, 1)
    lab = oklab(lin)
    h, c = hue_chroma(lab)
    L = lab[:, 0]
    sh = _cap((c[s["dark"]] / .035) ** 2).mean()
    hi = _cap((np.maximum(c[s["light"]] - .008, 0) / .03) ** 2, 9).mean()
    # bright areas must not pick up color they didn't have
    tint = ((L > .8) * np.maximum(c - s["c0"] - .015, 0)).mean()
    gray = 1 - np.exp(-(c / .03) ** 2 / 2).mean()
    purple = np.clip(np.minimum((h - 268) / 20, (356 - h) / 8), 0, 1) * np.minimum(c, .15)
    inky = ((h > 235) & (h <= 295) & (L < .42)) * np.minimum(c, .12)
    teal = ((h > 165) & (h <= 235) & (L < .8)) * np.minimum(c, .12)
    e = 1.1 * sh + .9 * hi + 3.0 * gray + 34 * purple.mean() + 22 * inky.mean() + 18 * teal.mean() + 90 * tint
    e += 4 * np.maximum(c.mean() - .11, 0) / .03
    for patch, w in s["skin"]:
        p = np.clip(undensity(bend(patch, curves(axis, s["z"]))), 0, 1)
        e += w * skin_cost(np.median(oklab(p), 0))
    a = np.asarray(axis)
    e += .5 * ((a[:2] / .3) ** 2).mean() + .6 * _cap((a[2] / .07) ** 2, 25).mean() + .8 * (((a[0] - 2 * a[1] + a[2]) / .4) ** 2).mean()
    if prior is not None:
        e += prior_w * (((a - prior) / .12) ** 2).mean()
    return float(e)


def sample(rgb8, faces=()):
    """What the fit needs from a frame, from a small blurred copy so grain and dust don't vote."""
    import cv2
    h, w = rgb8.shape[:2]
    k = 260 / max(h, w)
    small = cv2.resize(rgb8, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    small = cv2.medianBlur(small, 3)
    mx, my = max(2, int(small.shape[1] * .03)), max(2, int(small.shape[0] * .03))
    d = density(to_linear(small[my:-my, mx:-mx])).reshape(-1, 3)
    rng = np.random.default_rng(1)
    if len(d) > 1800:
        d = d[rng.choice(len(d), 1800, replace=False)]
    m = d.mean(1)
    skin = []
    for x, y, fw, fh, score in faces:
        if score < .8 or fw < 22:
            continue
        p = rgb8[max(0, int(y + .3 * fh)):int(y + .85 * fh), max(0, int(x + .2 * fw)):int(x + .8 * fw)]
        if p.size < 300:
            continue
        p = density(to_linear(cv2.GaussianBlur(p, (0, 0), 1.5))).reshape(-1, 3)
        q = p.mean(1)
        p = p[(q > np.percentile(q, 15)) & (q < np.percentile(q, 65))]
        lum = float(np.median(p.mean(1)))
        if .06 < lum < 1.5:
            skin.append((p[:: max(1, len(p) // 60)], min(fw, 160) / 160 + .35))
    total = sum(w for _, w in skin) or 1
    skin = [(p, 1.7 * w / max(total, 1)) for p, w in skin]
    return {"d": d, "z": zones(d), "dark": m >= np.percentile(m, 95), "light": m <= np.percentile(m, 5), "skin": skin,
            "c0": hue_chroma(oklab(np.clip(undensity(d), 0, 1)))[1]}


def fit(s, prior=None, prior_w=0.0, seed=0):
    """Cross-entropy search from several starts: untouched, the frame's own dark and light ends, the roll."""
    m = s["d"].mean(1)
    ends = np.array([np.median(s["d"][k], 0) for k in (s["dark"], np.abs(m - np.median(m)) < .05, s["light"])])
    own = np.stack([ends[:, 0] - ends[:, 1], ends[:, 2] - ends[:, 1]], 1)
    starts = [ZERO, own.clip(-1, 1), own.clip(-1, 1) * .5] + ([np.asarray(prior)] if prior is not None else [])
    rng, best = np.random.default_rng(seed), (1e9, ZERO)
    for start in starts:
        mu, sd = start.astype(float), np.full((3, 2), .16)
        for _ in range(12):
            pop = np.concatenate([mu[None], mu + sd * rng.standard_normal((25, 3, 2))]).clip(-1.3, 1.3)
            e = np.array([energy(p, s, prior, prior_w) for p in pop])
            o = np.argsort(e)[:7]
            if e[o[0]] < best[0]:
                best = (e[o[0]], pop[o[0]])
            mu, sd = pop[o].mean(0), pop[o].std(0) + .006
    return best[1], best[0]


# ---------------------------------------------------------------- tone and finishing

def smooth(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def tone_points(lin):
    """Flare to subtract and gain to apply, from robust ends of the corrected frame, edges ignored."""
    h, w = lin.shape[:2]
    y = lin[int(h * .03):int(h * .97), int(w * .03):int(w * .97)].reshape(-1, 3) @ LUMA
    lo, hi = np.percentile(y, .4), np.percentile(y, 99.5)
    flare = np.clip(lo - .0035, 0, .05)
    return float(flare), float(np.clip(.90 / max(hi - flare, 1e-3), 1, 1.35))


def tone(lin, flare, gain, gamma=1.0, sat=1.0):
    y = np.maximum(lin @ LUMA, 1e-5)[..., None]
    soft = np.maximum(y - flare, 0) / (1 - flare)
    if gain > 1:                                   # a shoulder, so highlights roll off and don't clip
        g, k = soft * gain, .75
        soft = np.where(g > k, k + (1 - k) * np.tanh((g - k) / (1 - k)), g)
    if gamma != 1:
        soft = np.clip(soft, 0, 1) ** gamma
    out = np.maximum(lin - flare * np.minimum(lin / y, 1.5), 0)
    out = out * (soft / np.maximum(out @ LUMA, 1e-5)[..., None])
    return soft + (out - soft) * sat if sat != 1 else out


def keep_brightness(before, after, most=.72):
    """A gamma that gives back most of the brightness that left with the cast."""
    a = np.median(np.cbrt(before.reshape(-1, 3) @ LUMA)); b = np.median(np.cbrt(after.reshape(-1, 3) @ LUMA))
    if not .12 < b < a:
        return 1.0
    return float(np.clip(1 + .75 * (np.log(a) / np.log(b) - 1), most, 1))


def calm_highlights(before, after):
    """Bright areas may lose color, never gain it: a white sky stays white when the mids are pulled warm."""
    y = np.cbrt(np.maximum(after @ LUMA, 0))
    w = smooth(y, .70, .90)
    if w.max() == 0:
        return after
    c0, c1 = hue_chroma(oklab(before))[1], hue_chroma(oklab(after))[1]
    limit = np.maximum(c0, .018)
    keep = 1 - .85 * w * np.clip(1 - limit / np.maximum(c1, 1e-4), 0, 1)
    g = (after @ LUMA)[..., None]
    return g + (after - g) * keep[..., None]


def _box(x, r):
    import cv2
    return cv2.boxFilter(x, -1, (2 * r + 1, 2 * r + 1), borderType=cv2.BORDER_REFLECT)


def quiet_weak_channels(d, cs, r):
    """Correcting a dead channel amplifies its grain. Smooth how much it differs from green, guided by the
    picture's own edges, and only where the curve is steep. Luminance detail lives in the other channels."""
    guide = d[..., 1]
    mg = _box(guide, r); vg = _box(guide * guide, r) - mg * mg + .0012
    out = d.copy()
    for c in (0, 2):
        a = np.clip((np.gradient(cs[c], GRID) - 1.1) / .7, 0, 1)
        if a.max() < .05:
            continue
        diff = d[..., c] - guide
        md = _box(diff, r)
        k = (_box(guide * diff, r) - mg * md) / vg
        flat = _box(k, r) * guide + _box(md - k * mg, r)
        w = _box(np.interp(d[..., c], cs[c], a).astype(np.float32), r)
        out[..., c] = guide + diff + (flat - diff) * w
    return out


def correct(rgb8, axis, z, strength=1.0, sat=1.0, gamma=1.0, black=1.0, grain=True):
    """The whole color pass on an 8-bit sRGB image. Returns 8-bit sRGB."""
    lin = to_linear(rgb8)
    cs = curves(np.asarray(axis, float) * strength, np.asarray(z, float))
    d = bend(density(lin), cs)
    if grain:
        d = quiet_weak_channels(d, cs, max(1, round(max(rgb8.shape) / 480)))
    out = np.maximum(undensity(d), 0)
    flare, gain = tone_points(out)
    t = smooth(strength, 0, .6)
    flare, gain = flare * t * black, 1 + (gain - 1) * t
    flat = tone(out, flare, gain)
    g = keep_brightness(lin[::4, ::4], flat[::4, ::4]) * gamma
    out = calm_highlights(lin, tone(out, flare, gain, g, sat))
    return (to_srgb(out) * 255 + .5).astype(np.uint8)


# ---------------------------------------------------------------- words

HUES = [(12, "pink"), (45, "red"), (75, "orange"), (112, "yellow"), (160, "green"), (232, "teal"), (268, "blue"),
        (308, "purple"), (345, "magenta"), (361, "pink")]


def cast_of(off, level=.55):
    """The color a gray takes at this zone, as (word, OKLab chroma)."""
    full = np.array([off[0], 0, off[1]]); full = full - full @ np.array([.3, .6, .1])
    h, c = hue_chroma(oklab(np.clip(undensity(level + full), 0, 1)))
    return next(w for lim, w in HUES if h < lim), float(c)


def describe(axis):
    a = np.asarray(axis)
    word, c = cast_of(a[:2].mean(0))
    if c < .018:
        return "none"
    text = ("slight " if c < .04 else "moderate " if c < .085 else "strong ") + word
    hw, hc = cast_of(a[2], .15)
    return text + (f", {hw} highlights" if hc > .03 and hw != word else "")
