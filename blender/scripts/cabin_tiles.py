"""Tileable cabin materials with colour, height, roughness and age: plain numpy, no Blender needed.
Writes <name>_c.png (rgb = colour multiplier around .5 or real colour for cloth, a = height) and <name>_n.png (rg = normal, b = roughness)."""
import os, sys, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
N = 1024; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "textures", "cabin")
g = (np.arange(N) + .5) / N; X, Y = np.meshgrid(g, g)
blur = lambda a, s: gaussian_filter(a, s, mode="wrap")
unit = lambda a: (a - a.min()) / (np.ptp(a) + 1e-9)
mix = lambda a, b, t: a + (b - a) * t
def step(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def noise(freq, seed, octaves=1, gain=.5, aniso=(1, 1)):
    """Periodic spectral noise, unit variance, centred on 0."""
    r = np.random.default_rng(seed); out = 0; amp = 1
    fx = np.fft.fftfreq(N, 1 / N)[None, :] / aniso[0]; fy = np.fft.fftfreq(N, 1 / N)[:, None] / aniso[1]; f = np.hypot(fx, fy); w = np.fft.fft2(r.normal(size=(N, N)))
    for o in range(octaves):
        c = freq * 2 ** o; n = np.fft.ifft2(w * np.exp(-((f - c) / (c * .45)) ** 2)).real; out = out + amp * n / (n.std() + 1e-9); amp *= gain; w = np.roll(w, 37, 0)
    return out / np.std(out)


def cells(n, seed, warp=0, jitter=.9, stretch=1.):
    """Jittered-grid Voronoi: F1, F2-F1 and a random value per cell. Tiles."""
    r = np.random.default_rng(seed); J = (r.random((n, n, 2)) - .5) * jitter + .5; V = r.random((n, n)); u, v = X * n, Y * n
    if warp: u = u + noise(5, seed + 1, 3) * warp; v = v + noise(5, seed + 2, 3) * warp
    iu, iv = np.floor(u).astype(int), np.floor(v).astype(int); d1 = np.full(X.shape, 9.); d2 = d1.copy(); val = np.zeros(X.shape)
    for a in range(-2, 3):
        for b in range(-2, 3):
            ci, cj = (iv + b) % n, (iu + a) % n; d = np.hypot((iu + a + J[ci, cj, 0] - u), (iv + b + J[ci, cj, 1] - v) * stretch); m = d < d1
            d2 = np.where(m, d1, np.minimum(d2, d)); val = np.where(m, V[ci, cj], val); d1 = np.where(m, d, d1)
    return d1, d2 - d1, val


def lines(count, seed, length, width, curl=.0, soft=.6):
    """Scattered hairline scratches, accumulated on a wrapped canvas."""
    r = np.random.default_rng(seed); a = np.zeros((N, N))
    for _ in range(count):
        x, y, t = r.random() * N, r.random() * N, r.random() * 6.283; L = int(length * N * (.3 + r.random())); k = (r.random() - .5) * curl; s = .3 + .7 * r.random(); i = np.arange(L); th = t + k * i / max(1, L)
        px = (x + np.cumsum(np.cos(th))).astype(int) % N; py = (y + np.cumsum(np.sin(th))).astype(int) % N; a[py, px] = np.maximum(a[py, px], s * np.sin(i / L * np.pi) ** .5)
    return np.clip(blur(a, soft * width) * (1 + width), 0, 1)


def creases(seed, freq, sharp, thresh):
    """Branching folds: ridges of warped noise, only where a slow mask lets them."""
    wx, wy = noise(4, seed + 7, 3) * N * .018, noise(4, seed + 8, 3) * N * .018; b = noise(freq, seed, 3, .55, (1, 1.9)); I, J = np.meshgrid(np.arange(N), np.arange(N)); b = map_coordinates(b, [J + wy, I + wx], order=1, mode="wrap")
    return np.exp(-np.abs(b) * sharp) * step(thresh, thresh + 1.2, noise(3, seed + 3, 2))


def save(name, h, amp, col, rough):
    """amp: relief in tile units (height 0..1 -> fraction of the tile)."""
    k = N * amp / 2; dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k; L = np.sqrt(dx * dx + dy * dy + 1)
    if col.ndim == 2: col = np.repeat(col[..., None], 3, 2)
    a = np.concatenate([col, unit(h)[..., None]], 2); n = np.stack([-dx / L * .5 + .5, -dy / L * .5 + .5, rough], 2)
    for t, d in (("c", a), ("n", n)): Image.fromarray((np.clip(d, 0, 1) * 255 + .5).astype(np.uint8)).save(os.path.join(OUT, f"{name}_{t}.png"))
    print(name, "colour", col.mean().round(3), "+-", col.std().round(3), "rough", rough.mean().round(2), "slope", np.sqrt(dx * dx + dy * dy).mean().round(3))
tone = lambda base, warm: np.stack([base * (1 + warm), base, base * (1 - warm)], 2)


def leather():  # 20 cm of full-grain hide: irregular pebbles, pores, soft wrinkles, a few healed scars
    _, e1, v1 = cells(74, 11, .42); _, e2, v2 = cells(170, 12, .5); peb = step(.02, .42, e1) * (.75 + .25 * v1); fine = step(.02, .5, e2); fold = creases(13, 7, 5.5, .15); pore = step(.80, .97, unit(noise(210, 14))); scar = lines(5, 15, .10, 2.2, 1.5)
    slow = noise(3, 16, 3); h = peb * .62 + fine * .16 - fold * .75 - pore * .20 + blur(noise(24, 17), 1) * .07 + scar * .25
    c = .5 * (.80 + .17 * peb + .07 * fine) * (1 + .070 * slow + .055 * (v1 - .5)) * (1 - .34 * fold) * (1 - .22 * pore) * (1 + .25 * scar)
    save("leather", h, .0062, tone(c, .018 * noise(4, 18, 2)), .74 - .24 * peb - .05 * fine + .10 * fold + .055 * slow)
def worn():  # 26 cm: flattened grain, long branching creases, finish cracked down to paler hide
    _, e1, v1 = cells(96, 21, .5); peb = step(.0, .34, e1); f1 = creases(22, 5, 5.0, -.75); f2 = creases(23, 13, 6.5, -.35); f = np.clip(f1 + .55 * f2, 0, 1); d1, e3, _ = cells(46, 24, 1.0, .95); crack = (1 - step(.0, .055, e3)) * step(.25, 1.1, f1 * 1.4 + .35 * noise(6, 25, 2)); rub = step(.2, 1.5, noise(5, 26, 3)); scr = lines(46, 27, .07, 1.2, .9)
    h = peb * .22 * (1 - .6 * rub) - f * 1.0 - crack * .5 - scr * .16 + blur(noise(9, 28, 2), 2) * .10
    c = .5 * (.92 + .06 * peb) * (1 + .13 * rub) * (1 - .40 * f) * (1 + .55 * crack) * (1 + .32 * scr) * (1 + .05 * noise(3, 29, 2)); save("worn", h, .0085, tone(c, .03 * rub + .05 * crack), .50 - .15 * rub + .22 * f + .25 * crack + .10 * scr + .03 * peb)
def perf():  # 12 cm perforated hide
    n = 20; u = (X * n) % 1 - .5; v = (Y * n + .5 * (np.floor(X * n) % 2)) % 1 - .5; r = np.hypot(u, v); hole = 1 - step(.125, .175, r); lip = np.exp(-((r - .22) / .06) ** 2); _, e1, v1 = cells(46, 31, .4); peb = step(.02, .42, e1); fold = creases(32, 5, 6, .3)
    save("perf", peb * .30 - hole * 1.6 + lip * .16 - fold * .5, .0065, .5 * (.86 + .14 * peb) * (1 - .88 * hole) * (1 - .25 * fold) * (1 + .06 * noise(3, 33, 2)), .66 - .16 * peb + .3 * hole)
def plastic():  # 10 cm of moulded hair-cell grain with scuffs and dust in the valleys
    _, e1, v1 = cells(66, 41, .8, .95, 1.5); _, e2, _ = cells(150, 42, .5); s = noise(190, 43); sc = lines(60, 44, .09, 1.0, .5); scuff = lines(16, 45, .05, 5, .7) * step(-.2, 1, noise(8, 46)); g1 = step(.03, .30, e1)
    save("plastic", g1 * .5 + step(.03, .4, e2) * .18 + s * .035 - sc * .25, .0050, .5 * (.88 + .12 * g1) * (1 + .045 * noise(4, 47, 3)) * (1 + .75 * sc + .45 * scuff) + .035 * (1 - g1), .66 - .10 * g1 + .05 * noise(5, 48, 2) - .20 * scuff + .06 * s)
def brushed():  # 16 cm brushed metal: fine streaks, handling marks, tarnish
    st = noise(150, 51, 2, .6, (.035, 1.6)); st2 = noise(60, 52, 1, .5, (.05, 1.4)); sc = lines(70, 53, .12, .8, .4); deep = lines(9, 54, .10, 1.6, .3); tar = step(.4, 2, noise(6, 55, 3))
    save("brushed", st * .06 + st2 * .05 - sc * .22 - deep * .45, .0022, .5 * (1 + .035 * st + .03 * st2) * (1 - .16 * tar) * (1 + .20 * sc) * (1 - .25 * deep), .36 + .045 * st + .03 * st2 + .16 * tar + .15 * sc + .20 * deep)
def suede():  # 16 cm microfibre: short nap brushed into light and dark patches
    fib = noise(230, 61, 1, .5, (1, .45)); clump = noise(70, 62, 2); nap = step(-.7, .7, noise(4.5, 63, 3)); pill = step(2.1, 3., noise(44, 64))
    save("suede", fib * .10 + clump * .10 + pill * .4, .0042, tone(.5 * (.90 + .20 * nap) * (1 + .06 * fib + .07 * clump) * (1 + .18 * pill), .01 * clump), .93 - .10 * nap + .02 * fib)
def carpet():  # 9 cm cut pile, trodden in places
    d, e, v = cells(64, 71, .5); d2, _, v2 = cells(120, 72, .5); tuft = 1 - step(.1, .62, d); lint = lines(26, 73, .05, 1.0, 5) ; flat = step(-.2, 1.4, noise(4, 74, 2))
    save("carpet", tuft * .8 * (1 - .4 * flat) + (1 - step(.1, .6, d2)) * .25, .013, tone(.5 * (.45 + .62 * tuft) * (.82 + .36 * v) * (1 - .10 * flat) + .30 * lint, .05 * (v2 - .5)), .97 - .06 * tuft)
def gloss():  # 22 cm of gloss black: swirl marks, finger smears, settled dust
    sw = lines(260, 81, .10, .6, 2.6); sm = step(.5, 2.0, noise(5, 82, 3)) * (.75 + .25 * np.sin(noise(7, 83) * 14)); dust = step(2.7, 3.6, noise(120, 84)) + step(2.9, 3.6, noise(200, 85))
    save("gloss", -sw * .2 + noise(3, 86) * .02 + dust * .3, .0010, .5 * (1 + .35 * sw + .55 * sm) + .40 * np.clip(dust, 0, 1), .10 + .16 * sw + .24 * sm + .5 * np.clip(dust, 0, 1))
def cloth():  # 12 cm woven check: charcoal ground, bone and rust lines (own sett); real colour, not a multiplier
    n = 96; warp = (np.floor(X * n) % n).astype(int); weft = (np.floor(Y * n) % n).astype(int); C = np.array([[.052, .054, .058], [.46, .42, .34], [.40, .125, .045], [.115, .120, .125]]); sett = np.zeros(48, int); sett[4:10] = 3; sett[13:15] = 1; sett[18:30] = 3; sett[23:25] = 2; sett[33:35] = 1; sett[38:44] = 3
    a, b = C[sett[warp % 48]], C[sett[weft % 48]]; over = ((warp + weft) % 4) < 2; fu, fv = (X * n) % 1 - .5, (Y * n) % 1 - .5; yarn = np.where(over, np.cos(fu * np.pi), np.cos(fv * np.pi)); fray = noise(260, 91) * .5 + noise(120, 92) * .5; fuzz = lines(120, 93, .02, .8, 3)
    c = np.where(over[..., None], a, b) * (.55 + .5 * yarn + .13 * fray)[..., None] * (1 + .10 * noise(4, 94, 3))[..., None]; fade = step(.3, 1.8, noise(5, 95, 2))[..., None]; c = mix(c, c.mean(2, keepdims=True) * 1.3 + .02, .35 * fade) + .10 * fuzz[..., None]
    save("cloth", yarn * .55 + over * .12 + fray * .10, .0068, np.sqrt(np.clip(c, 0, 1)), .90 + .05 * fray)
if __name__ == "__main__":
    for f in (leather, worn, perf, plastic, brushed, suede, carpet, gloss, cloth):
        if len(sys.argv) < 2 or f.__name__ in sys.argv[1:]: f()
