"""Sculpts the 3D controller as solid volumes (signed distances, millimetres) and writes pad3d-data.js.
Run from the repository root:  pip install numpy scipy scikit-image fast-simplification pillow
                               python3 tools/build-pad3d.py
Axes: x right, y towards the triggers, z out of the face. Only the outline comes from the 2D picture."""
import base64, glob, json, os
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from skimage import measure
import fast_simplification

S = 160 / 880                                   # mm per picture pixel
CX, CY = 440, 250
P = lambda x, y: ((x - CX) * S, (CY - y) * S)   # picture pixel -> mm

# ---- outline of the picture as a smooth 2D distance (negative inside)
im = np.array(Image.open('assets/controllers/00.webp').convert('RGBA'))[:, :, 3] > 128
pad = 90
im = np.pad(im, pad)
im = ndi.binary_opening(ndi.binary_closing(im, iterations=12), iterations=10)
d2 = (ndi.distance_transform_edt(~im) - ndi.distance_transform_edt(im)) * S
OUT = ndi.gaussian_filter(d2, 4)
def outline(x, y, f=OUT):
    return ndi.map_coordinates(f, [CY - y / S + pad, x / S + CX + pad], order=1, mode='nearest')

smax = lambda a, b, k: np.maximum(a, b) + np.maximum(k - np.abs(a - b), 0) ** 2 / (4 * k)
smin = lambda a, b, k: np.minimum(a, b) - np.maximum(k - np.abs(a - b), 0) ** 2 / (4 * k)
def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def poly(x, y, pts, r=0):
    """2D distance to a polygon given in picture pixels, corners rounded by r mm"""
    q = np.array([P(*p) for p in pts]); d = np.full(x.shape, 1e9); s = np.ones(x.shape)
    for i in range(len(q)):
        a, b = q[i], q[i - 1]; e = b - a; wx, wy = x - a[0], y - a[1]
        t = np.clip((wx * e[0] + wy * e[1]) / (e @ e), 0, 1)
        d = np.minimum(d, (wx - e[0] * t) ** 2 + (wy - e[1] * t) ** 2)
        c1, c2, c3 = y >= a[1], y < b[1], e[0] * wy > e[1] * wx
        s = np.where((c1 & c2 & c3) | (~c1 & ~c2 & ~c3), -s, s)
    return s * np.sqrt(d) - r
def box2(x, y, c, hw, hh, r, ang=0):
    cx, cy = P(*c); u, v = x - cx, y - cy; ca, sa = np.cos(ang), np.sin(ang); u, v = u * ca + v * sa, -u * sa + v * ca
    a, b = np.abs(u) - hw + r, np.abs(v) - hh + r
    return np.hypot(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0) - r
def disc(x, y, c, r): cx, cy = P(*c); return np.hypot(x - cx, y - cy) - r

STICK = [(297, 360), (584, 360)]
# ---- main volume
def middle(x, y):
    """height of the middle of the body: the grips sweep back, the top edge drops a little"""
    down = np.maximum(0, 2 - y); g = step(24, 50, np.abs(x))
    return -0.0115 * down ** 2 * g - 0.010 * np.maximum(0, y - 12) ** 2 - 0.0011 * x ** 2
def body(x, y, z, grow=0.0):
    ax = np.abs(x); g = step(26, 56, ax) * step(26, -12, y)
    di = np.maximum(0, -outline(x, y))
    r = 15 - 1.0 * g                                    # width over which the edge rounds off
    front = 10.5 + 2.0 * g; back = 15.5 + 1.5 * g       # half thicknesses
    zz = z - middle(x, y)
    a = np.clip(1 - di / r, 0, None) + np.maximum(0, outline(x, y)) / r
    b = np.where(zz > 0, zz / front, -zz / back)
    p = 2.25
    f = ((a ** p + b ** p) ** (1 / p) - 1) * 11.5
    return f - grow
def housings(x, y, z):
    """round black housings of the sticks"""
    d = 1e9
    for c in STICK:
        cx, cy = P(*c); top = 9.6
        rr = np.hypot(x - cx, y - cy) + 0.028 * np.maximum(0, 5 - z) ** 2      # narrows towards the back
        a, b = rr - 12.3 + 3, np.abs(z + 4) - (top + 4) + 3
        q = np.hypot(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0) - 3
        d = np.minimum(d, q)
    return d
def wells(x, y, z):
    d = 1e9
    for c in STICK:
        cx, cy = P(*c); rr = np.hypot(x - cx, y - cy)
        d = np.minimum(d, np.sqrt(rr ** 2 + ((z - 11.5) * 1.15) ** 2) - 11.2)
    return d
# ---- 2D regions
mir = lambda pts: [(880 - x, y) for x, y in pts]
WING = [(-60, 60), (70, 40), (84, 104), (104, 126), (150, 132), (212, 128), (240, 116), (250, 128), (257, 180), (273, 248), (262, 276), (230, 312), (196, 366), (150, 440), (112, 520), (-60, 560)]
PADL = [(268, 104), (612, 104), (621, 122), (612, 178), (594, 262), (584, 274), (296, 274), (286, 262), (268, 178), (259, 122)]
def wing(x, y): return np.minimum(poly(x, y, WING, 0), poly(x, y, mir(WING), 0))
def tpad(x, y): return poly(x, y, PADL, 1.6)
def bridge(x, y): return poly(x, y, [(232, 20), (648, 20), (650, 88), (606, 92), (274, 92), (230, 88)], 0.6)
BUMP = [(96, 20), (212, 20), (218, 100), (206, 116), (150, 120), (112, 114), (96, 100)]
def bump(x, y): return np.minimum(poly(x, y, BUMP, 0), poly(x, y, mir(BUMP), 0))
BTN = dict(triangle=(726, 202), circle=(790, 256), cross=(722, 312), square=(657, 258))
DPAD = dict(up=(157, 214), down=(157, 299), left=(112, 257), right=(202, 257))
def dkey(x, y, k):
    # an arrow-shaped key pointing to the middle of the cross
    c = {'up': [(133, 200), (181, 200), (181, 232), (157, 251), (133, 232)], 'down': [(133, 314), (181, 314), (181, 282), (157, 263), (133, 282)],
         'left': [(88, 234), (124, 234), (147, 257), (124, 280), (88, 280)], 'right': [(226, 234), (190, 234), (167, 257), (190, 280), (226, 280)]}[k]
    return poly(x, y, c, 0.9)

def surf(x, y):
    """height of the front face above z = 0 (closed form of body() = 0)"""
    ax = np.abs(x); g = step(26, 56, ax) * step(26, -12, y); a = np.clip(1 - np.maximum(0, -outline(x, y)) / (15 - g), 0, 1)
    return middle(x, y) + (10.5 + 2 * g) * np.maximum(0, 1 - a ** 2.25) ** (1 / 2.25)

GAP = 0.32
def core(x, y, z):
    b = smin(body(x, y, z, -1.7), housings(x, y, z), 7)
    return smax(b, -wells(x, y, z), 0.8)
def shell(x, y, z):
    front = z > middle(x, y)
    w = np.minimum(wing(x, y), bridge(x, y))
    rear = np.minimum(w, poly(x, y, [(200, 40), (680, 40), (640, 250), (560, 318), (320, 318), (240, 250)], 2))
    reg = np.where(front, w, rear)
    skin = body(x, y, z)
    # room for the stick housings, the bumpers and the triggers
    hs = np.minimum(disc(x, y, STICK[0], 13.1), disc(x, y, STICK[1], 13.1))
    s = smax(skin, reg + GAP, 1.1)
    s = smax(s, -(hs - GAP), 0.9)
    s = smax(s, -np.maximum(bump(x, y) - GAP, -(z - middle(x, y)) - 9), 0.9)
    s = smax(s, -(tpad(x, y) - 1.3 + np.where(front, 0, 99)), 0.9)
    # recesses around the buttons
    zs = z - surf(x, y)
    for c in BTN.values(): s = smax(s, -np.maximum(disc(x, y, c, 5.75), -zs - 1.5), 0.6)
    for k in DPAD: s = smax(s, -np.maximum(dkey(x, y, k) - 0.45, -zs - 1.5), 0.6)
    for c, a in (((226, 172), 0.2), ((655, 172), -0.2)): s = smax(s, -np.maximum(box2(x, y, c, 2.7, 4.1, 2.7, a), -zs - 1.2), 0.5)
    return s
def touchpad(x, y, z):
    zs = z - surf(x, y)
    return np.maximum(smax(smax(zs + 0.05, tpad(x, y), 1.2), -zs - 4, 0.5), -(np.minimum(disc(x, y, STICK[0], 13.2), disc(x, y, STICK[1], 13.2))))
def light(x, y, z):
    t = tpad(x, y); zs = z - surf(x, y); cx, cy = P(440, 185)
    return np.maximum(np.maximum(np.maximum(t - 1.15, -(t - 0.2)), np.maximum(zs + 0.25, -zs - 3)), np.maximum(y - P(0, 112)[1], P(0, 262)[1] - y))
def bumpers(x, y, z):
    m = z - middle(x, y)
    s = smax(body(x, y, z, 0.7), bump(x, y), 1.6)
    return np.maximum(smax(s, -m - 5.5, 1.5), -(body(x, y, z) + 5))
def key(reg, rise):
    """a button: rounded top following the face"""
    def f(x, y, z):
        zs = z - surf(x, y) - rise
        return np.maximum(smax(zs, reg(x, y), 1.3), -zs - 5)
    return f
def trigger(side):
    cx = P(157, 0)[0] * side
    def f(x, y, z):
        u = (x - cx) * side                     # + towards the middle
        # curved lever behind the bumper: a fat rounded blade, hollowed for the finger
        yy, zz = y - 31, z + 17
        a = 0.36; yy, zz = yy * np.cos(a) + zz * np.sin(a), -yy * np.sin(a) + zz * np.cos(a)
        w = 11.2 + 0.05 * zz
        q = ((np.abs(u) / w) ** 3.2 + (np.abs(yy) / 11.5) ** 2.6 + (np.abs(zz) / 14) ** 3) ** (1 / 3) - 1
        q = q * 10
        hollow = 17 - np.hypot(yy - 25.5, (zz + 4) * 0.85)
        return smax(q, hollow, 3)
    return f
def symbols(x, y, z):
    zs = z - surf(x, y) - 1.32; w = 0.33; d = np.full(x.shape, 1e9)
    d = np.minimum(d, np.abs(disc(x, y, BTN['circle'], 2.55)) - w)
    d = np.minimum(d, np.abs(box2(x, y, BTN['square'], 2.15, 2.15, 0.2)) - w)
    cx, cy = BTN['triangle']; k = 1 / S
    d = np.minimum(d, np.abs(poly(x, y, [(cx, cy - 2.75 * k), (cx - 2.55 * k, cy + 1.7 * k), (cx + 2.55 * k, cy + 1.7 * k)], 0)) - w)
    for a in (np.pi / 4, -np.pi / 4): d = np.minimum(d, box2(x, y, BTN['cross'], 2.9, w, 0.1, a))
    d = np.maximum(d, np.abs(zs) - 0.22)
    e = np.full(x.shape, 1e9)
    for n, (dx, dy) in dict(up=(0, -1), down=(0, 1), left=(-1, 0), right=(1, 0)).items():
        c = DPAD[n]; c = (c[0] + dx * 2, c[1] + dy * 2); q = 9; t = [(c[0] + dx * q, c[1] + dy * q), (c[0] - dx * 6 + dy * 6.5, c[1] - dy * 6 + dx * 6.5), (c[0] - dx * 6 - dy * 6.5, c[1] - dy * 6 - dx * 6.5)]
        e = np.minimum(e, poly(x, y, t, 0))
    return np.minimum(d, np.maximum(e, np.abs(zs + 0.35) - 0.22))
def small(x, y, z):
    """speaker holes, microphone slot, rear of the pills: dark inlays"""
    zs = z - surf(x, y) + 1.0; d = np.full(x.shape, 1e9)
    for j, row in enumerate(([409, 425.5, 442, 458.5, 475], [417, 433.5, 450, 466.5])):
        for px in row: d = np.minimum(d, disc(x, y, (px - 2, 300 + j * 11), 0.72))
    return np.maximum(d, np.abs(zs) - 0.25)

PARTS = {}
def part(name, f, lo, hi, h, tris):
    ax = [np.arange(a - 2 * h, b + 3 * h, h) for a, b in zip(lo, hi)]
    X, Y, Z = np.meshgrid(*ax, indexing='ij'); V = f(X, Y, Z).astype(np.float32)
    v, t, _, _ = measure.marching_cubes(V, 0, spacing=(h, h, h)); v += [a[0] for a in ax]
    t = t[:, ::-1]
    if len(t) > tris: v, t = fast_simplification.simplify(v.astype(np.float32), t.astype(np.int32), target_count=tris, agg=4)
    e = h * 0.7; g = lambda dx, dy, dz: f(v[:, 0] + dx, v[:, 1] + dy, v[:, 2] + dz)
    n = np.stack([g(e, 0, 0) - g(-e, 0, 0), g(0, e, 0) - g(0, -e, 0), g(0, 0, e) - g(0, 0, -e)], 1); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
    # orient the triangles with the normals
    fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    if (fn * n[t].mean(1)).sum() < 0: t = t[:, ::-1]
    PARTS[name] = (v.astype(np.float32), n.astype(np.float32), t.astype(np.uint32)); print(f'{name:10} {len(v):6} v {len(t):6} t')

W = (-81, -45, -48); T = (81, 40, 18)
part('core', core, W, T, 0.8, 11000)
part('shell', shell, W, T, 0.5, 30000)
part('pad', touchpad, (-38, -8, -6), (38, 32, 16), 0.5, 7000)
part('light', light, (-38, -8, -6), (38, 32, 16), 0.35, 5000)
part('bumpers', bumpers, (-68, 20, -16), (68, 38, 14), 0.5, 7000)
for n, c in BTN.items():
    x, y = P(*c); part(n, key(lambda a, b, c=c: disc(a, b, c, 5.2), 1.3), (x - 7, y - 7, -8), (x + 7, y + 7, 16), 0.3, 1600)
for n, c in DPAD.items():
    x, y = P(*c); part(n, key(lambda a, b, n=n: dkey(a, b, n), 1.0), (x - 9, y - 9, -8), (x + 9, y + 9, 16), 0.3, 1600)
for n, c, a in (('create', (226, 172), 0.2), ('options', (655, 172), -0.2)):
    x, y = P(*c); part(n, key(lambda p, q, c=c, a=a: box2(p, q, c, 2.2, 3.6, 2.2, a), 0.8), (x - 6, y - 7, -8), (x + 6, y + 7, 16), 0.3, 1200)
part('ps', lambda x, y, z: np.maximum(smax(z - surf(x, y) - 0.1, box2(x, y, (440, 345), 4.6, 2.9, 2.9), 0.9), -(z - surf(x, y)) - 4), (-7, -22, -4), (7, -13, 16), 0.3, 1400)
part('mute', lambda x, y, z: np.maximum(smax(z - surf(x, y) - 0.1, box2(x, y, (440, 378), 4.4, 0.85, 0.85), 0.5), -(z - surf(x, y)) - 4), (-7, -27, -6), (7, -20, 16), 0.25, 1200)
part('l2', trigger(1), (-68, 16, -40), (-36, 52, 4), 0.5, 5000)
part('r2', trigger(-1), (36, 16, -40), (68, 52, 4), 0.5, 5000)
part('symbols', symbols, (-68, -16, 4), (68, 14, 15), 0.2, 5500)
part('holes', small, (-8, -14, 4), (8, -6, 14), 0.2, 1500)

# ---- ambient occlusion: how much of the whole controller is close, along the normal
solids = [core, shell, touchpad, bumpers, trigger(1), trigger(-1)]
def everything(x, y, z): return np.minimum.reduce([f(x, y, z) for f in solids])
def occlusion(v, n):
    o = np.zeros(len(v))
    for d, w in ((0.7, 0.5), (1.6, 0.3), (3.5, 0.16), (7, 0.07)):
        q = v + n * d; o += w * np.clip(d - everything(q[:, 0], q[:, 1], q[:, 2]), 0, d * 1.5) / d
    return np.clip(1 - o * 0.95, 0.12, 1)

blob, head = bytearray(), {}
LO, HI = np.array([-82, -46, -50]), np.array([82, 54, 20])
for name, (v, n, t) in PARTS.items():
    ao = occlusion(v, n)
    q = np.round((v - LO) / (HI - LO) * 65535).clip(0, 65535).astype('<u2'); m = np.round(n * 127).astype('i1'); a = np.round(ao * 127).astype('i1')[:, None]
    head[name] = [len(v), len(t) * 3, len(blob)]
    blob += q.tobytes() + np.hstack([m, a]).tobytes()
    blob += b'\0' * (-len(blob) % 4); blob += t.astype('<u2' if len(v) < 65536 else '<u4').tobytes(); blob += b'\0' * (-len(blob) % 4)
# colours of every edition: shell, touchpad, middle, action buttons
colors = {}
for f in sorted(glob.glob('assets/controllers/*.webp')):
    p = np.array(Image.open(f).convert('RGB').resize((880, 489))).astype(int)
    colors[os.path.basename(f)[:-5]] = [np.median(p[y - 4:y + 5, x - 4:x + 5].reshape(-1, 3), 0).astype(int).tolist() for x, y in ((60, 330), (440, 190), (380, 330), (657, 240 - 10))]
open('pad3d-data.js', 'w').write('// Generated by tools/build-pad3d.py: the parts of the 3D controller and the colours of each edition.\nwindow.PAD3D_DATA = '
    + json.dumps(dict(lo=LO.tolist(), hi=HI.tolist(), parts=head, colors=colors, sticks=[[*P(*c)] for c in STICK], bin=base64.b64encode(blob).decode()), separators=(',', ':')) + ';\n')
print('file', os.path.getsize('pad3d-data.js') // 1024, 'KB'); print(colors['00'], colors['02'])
