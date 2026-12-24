"""Dust: tiny dark specks on smooth, lit areas (sky, walls, snow), filled from the picture right beside them.

Dust on a slide blocks light, so it scans dark. Bright specks are gravel, glints and stars, and stay."""
import cv2
import numpy as np


def find(rgb8, faces=()):
    """Mask of specks. Nothing in busy areas, nothing on a face or the clothes below it, nothing bigger than about 1% of the frame."""
    h, w = rgb8.shape[:2]
    u = max(h, w) / 2880
    gray = cv2.cvtColor(rgb8, cv2.COLOR_RGB2GRAY)
    k = int(round(25 * u)) | 1
    bg = cv2.medianBlur(gray, max(5, k))
    diff = gray.astype(np.float32) - bg
    soft = cv2.GaussianBlur(diff, (0, 0), max(.6, 1.1 * u))
    r = max(9, int(round(75 * u)) | 1)
    noise = cv2.boxFilter(np.minimum(np.abs(soft), 12), -1, (r, r))
    slope = cv2.GaussianBlur(bg.astype(np.float32), (0, 0), 6 * u + .5)
    slope = np.hypot(cv2.Sobel(slope, cv2.CV_32F, 1, 0), cv2.Sobel(slope, cv2.CV_32F, 0, 1)) / 8 * 10 * u
    calm = (noise < 4.2) & (slope < 9) & (bg > 70)
    # stay clear of real edges, so a sign, a branch or a far-off face at the border of a sky isn't nibbled
    m = int(round(16 * u)) | 1
    calm = cv2.erode((slope < 9).astype(np.uint8), np.ones((m, m), np.uint8)).astype(bool) & calm
    limit = np.maximum(13, 5 * noise)
    # how much picture there is around the candidates, measured without them: shingles, rock and weave have
    # small dark marks of their own, so there only strong, near-black specks go, and past that nothing does
    first = cv2.dilate((-soft > limit * .4).astype(np.uint8), np.ones((5, 5), np.uint8))
    plain = np.where(first > 0, bg, gray).astype(np.float32)
    ok = 1 - first.astype(np.float32)
    band = np.minimum(np.abs(cv2.GaussianBlur(plain, (0, 0), 3 * u + .3) - cv2.GaussianBlur(plain, (0, 0), 12 * u + .6)), 12)
    detail = cv2.boxFilter(band * ok, -1, (r, r)) / np.maximum(cv2.boxFilter(ok, -1, (r, r)), .05)
    limit = limit + 34 * np.clip((detail - 1.1) / .7, 0, 1)
    calm &= detail < 2.8
    hit = (calm & (-soft > limit)).astype(np.uint8)
    for x, y, fw, fh, *_ in faces:
        for x0, y0, x1, y1 in ((-.3, -.3, 1.3, 1.4), (-1.1, 1, 2.1, 5)):   # the head, then the clothes: buttons look like dust
            hit[max(0, int(y + y0 * fh)):max(0, int(y + y1 * fh)), max(0, int(x + x0 * fw)):max(0, int(x + x1 * fw))] = 0
    grow = (calm & (-soft > limit * .4)).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(grow, connectivity=8)
    seeds = np.unique(lab[hit > 0])
    ok = np.zeros(n, bool)
    ok[seeds[seeds > 0]] = True
    side = np.maximum(st[:, cv2.CC_STAT_WIDTH], st[:, cv2.CC_STAT_HEIGHT])
    ok &= (st[:, cv2.CC_STAT_AREA] >= max(2, 5 * u * u)) & (st[:, cv2.CC_STAT_AREA] <= 420 * u * u) & (side <= 42 * u)
    count = int(ok.sum())
    return ok[lab].astype(np.uint8), bg, count


def clean(rgb8, faces=()):
    """Returns the image and how many specks were filled. A frame that is mostly specks is mold: leave it."""
    mask, _, count = find(rgb8, faces)
    if not count or mask.mean() > .025:
        return rgb8, 0
    u = max(rgb8.shape[:2]) / 2880
    e = max(1, round(2.5 * u))
    mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * e + 1, 2 * e + 1)))
    img = rgb8.astype(np.float32)
    # the surroundings, averaged from clean pixels only
    good, low, have = 1 - mask.astype(np.float32), np.zeros_like(img), np.zeros(mask.shape, np.float32)
    for sigma in (5 * u + .5, 14 * u + 1):
        w = cv2.GaussianBlur(good, (0, 0), sigma)
        near = cv2.GaussianBlur(img * good[..., None], (0, 0), sigma) / np.maximum(w, 1e-4)[..., None]
        use = np.clip((w - .08) / .12, 0, 1) * (1 - have)
        low += near * use[..., None]
        have += use
    low = np.where(have[..., None] > .02, low / np.maximum(have, 1e-4)[..., None], img)
    # the film's own grain, borrowed from right beside the speck, with anything stronger than grain cut off
    grain = np.clip(img - cv2.GaussianBlur(img, (0, 0), 2 * u + .5), -7, 7)
    fill, todo = low, mask.astype(bool)
    step = round(46 * u) + 3
    for dy, dx in ((0, step), (0, -step), (step, 0), (-step, 0)):
        free = todo & ~np.roll(mask, (dy, dx), (0, 1)).astype(bool)
        fill[free] += np.roll(grain, (dy, dx), (0, 1))[free]
        todo &= ~free
    a = cv2.GaussianBlur(mask.astype(np.float32), (0, 0), max(.5, .9 * u))[..., None]
    a = np.maximum(a, mask[..., None] * .999)
    return np.clip(img * (1 - a) + fill * a + .5, 0, 255).astype(np.uint8), count


def spot(rgb8, spots):
    """The flakes someone marked by hand: only what's nearly black inside each circle, filled from its edges."""
    h, w = rgb8.shape[:2]
    gray = cv2.cvtColor(rgb8, cv2.COLOR_RGB2GRAY).astype(np.float32)
    mask = np.zeros((h, w), np.uint8)
    yy, xx = np.mgrid[0:h, 0:w]
    for x, y, r in spots:
        near = (xx - x * w) ** 2 + (yy - y * h) ** 2 < (r * w) ** 2
        mask[near & (gray < np.median(gray[near]) * .72)] = 1
    e = max(1, round(3 * max(h, w) / 2880))
    mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * e + 1, 2 * e + 1)))
    out = cv2.inpaint(rgb8, mask, 5 * e, cv2.INPAINT_TELEA)
    grain = np.clip(rgb8 - cv2.GaussianBlur(rgb8.astype(np.float32), (0, 0), 2.5), -7, 7)
    step = round(46 * max(h, w) / 2880) + 3
    return np.where(mask[..., None] > 0, np.clip(out + np.roll(grain, step, 1), 0, 255), rgb8).astype(np.uint8)
