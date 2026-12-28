"""Cymadune logosunu çizer ve uygulama simgesini üretir.

    python tools/logo.py            # app/ içinden: web/icon.png, icon.png ve exe kaynağı
    python tools/logo.py preview D  # üç taslağı D klasörüne yan yana çizer

İşaret: ses halkaları gibi iç içe iki kum sırtı "C" harfini oluşturur, ortada titreşim noktası.
"""
import io
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

SAND_LIT = np.array([255, 208, 128], float)
SAND_DARK = np.array([138, 72, 36], float)
NIGHT_TOP = np.array([58, 34, 24], float)
NIGHT_BOTTOM = np.array([16, 11, 10], float)
SUN = np.array([-0.55, -0.62, 0.56])


def grid(size):
    v = (np.arange(size) + 0.5) / size * 2 - 1
    return np.meshgrid(v, v)


def noise(size, cell, seed):
    rng = np.random.default_rng(seed)
    n = max(2, int(size / cell))
    small = Image.fromarray((rng.random((n, n)) * 255).astype(np.uint8))
    return np.asarray(small.resize((size, size), Image.BICUBIC), float) / 255 - 0.5


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mark_c(x, y, bold):
    """İç içe hilal sırtlar. Küçük simgede iki kalın sırt kalır."""
    x = x - 0.045  # ağız sağa açık olduğu için görsel ağırlık solda kalıyor
    r = np.hypot(x, y)
    angle = np.arctan2(y, x)  # 0: sağ
    height = np.zeros_like(x)
    arcs = [(0.60, 0.150, 0.72), (0.30, 0.098, 0.92)] if not bold else [(0.58, 0.19, 0.78), (0.21, 0.0, 0.0)]
    for radius, half, mouth in arcs:
        if half <= 0:
            continue
        # uçlara doğru incelen hilal; ağız sağa bakar
        taper = smooth(mouth - 0.05, mouth + 1.25, np.abs(angle)) ** 0.62
        w = np.maximum(half * taper, 1e-4)
        d = (r - radius) / w
        # dış yamaç uzun ve yumuşak, iç yüz kısa ve dik: kumul kesiti
        side = np.where(d > 0, d, d * 1.25)
        h = np.clip(1 - np.abs(side), 0, 1) ** 0.85 * half * 1.5
        h = np.where(np.abs(angle) > mouth - 0.05, h * smooth(mouth - 0.05, mouth + 0.12, np.abs(angle)), 0)
        height = np.maximum(height, h)
    dot = 0.125 if not bold else 0.17
    bump = np.sqrt(np.clip(1 - (r / dot) ** 2, 0, 1)) * dot * 0.9
    return np.maximum(height, bump)


def mark_plate(x, y, bold):
    """Chladni plakası: kum, titreşmeyen çizgilerde toplanır."""
    u, v = (x / 0.74 + 1) / 2, (y / 0.74 + 1) / 2
    m, n = (1, 3)
    field = np.cos(m * np.pi * u) * np.cos(n * np.pi * v) - np.cos(n * np.pi * u) * np.cos(m * np.pi * v)
    width = 0.34 if not bold else 0.55
    inside = (np.abs(x) < 0.74) & (np.abs(y) < 0.74)
    return np.where(inside, np.clip(1 - np.abs(field) / width, 0, 1) ** 0.8 * 0.11, 0)


def mark_dune(x, y, bold):
    """Üst üste iki kumul sırtı, ses dalgası gibi kıvrılır."""
    height = np.zeros_like(x)
    for base, amp, half, phase in [(-0.16, 0.22, 0.17, 0.0), (0.34, 0.18, 0.19, 1.2)]:
        crest = base + amp * np.sin(x * 3.6 + phase)
        d = (y - crest) / (half * (1.25 if bold else 1.0))
        side = np.where(d > 0, d * 0.8, d * 1.7)
        h = np.clip(1 - np.abs(side), 0, 1) ** 0.85 * half * 1.3
        height = np.maximum(height, h * smooth(0.82, 0.62, np.abs(x)))
    sun = np.hypot(x - 0.36, y + 0.50)
    return np.maximum(height, np.sqrt(np.clip(1 - (sun / 0.17) ** 2, 0, 1)) * 0.12)


def render(mark, size, bold=False):
    scale = 4 if size <= 128 else 2
    n = size * scale
    x, y = grid(n)

    # yuvarlatılmış kare zemin
    corner = 0.46
    qx, qy = np.abs(x) - (0.96 - corner), np.abs(y) - (0.96 - corner)
    box = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - corner
    alpha = smooth(2.0 / n, -2.0 / n, box)

    t = np.clip((y + 1) / 2, 0, 1)[..., None]
    color = NIGHT_TOP * (1 - t) + NIGHT_BOTTOM * t
    glow = np.exp(-((x + 0.35) ** 2 + (y + 0.45) ** 2) * 1.7)[..., None]
    color = color + glow * np.array([52, 24, 8], float)

    height = mark(x, y, bold)
    gy, gx = np.gradient(height, 2 / n)
    normal = np.dstack([-gx * 1.25, -gy * 1.25, np.ones_like(height)])
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    lit = np.clip(normal @ (SUN / np.linalg.norm(SUN)), 0, 1)

    # sırtın zemine düşen gölgesi
    step = int(n * 0.035)
    shadow = np.roll(np.roll(height, step, 0), step, 1)
    color *= (1 - 0.55 * smooth(0.0, 0.05, shadow) * (height < 0.004))[..., None]

    tone = np.clip((lit - 0.12) / 0.82, 0, 1)[..., None]
    sand = SAND_DARK * (1 - tone) + SAND_LIT * tone
    if size >= 64:
        grain = noise(n, max(1.0, n / 330), 3) + 0.6 * noise(n, max(1.0, n / 150), 8)
        sand = sand * (1 + 0.20 * grain[..., None])
    cover = smooth(0.0015, 0.008, height)[..., None]
    color = color * (1 - cover) + sand * cover

    if size >= 128:  # sırtlardan dökülen tek tek taneler
        rng = np.random.default_rng(11)
        near = Image.fromarray((smooth(0.0, 0.02, height) * 255).astype(np.uint8)).resize((64, 64)).resize((n, n), Image.BILINEAR)
        near = np.asarray(near, float) / 255
        dots = Image.new('L', (n, n), 0)
        draw = ImageDraw.Draw(dots)
        ys, xs = np.nonzero((near > 0.04) & (height < 0.002) & (rng.random((n, n)) < 0.004 * near))
        for px, py in zip(xs, ys):
            r = rng.uniform(0.6, 1.8) * n / 1024
            draw.ellipse([px - r, py - r, px + r, py + r], fill=int(rng.uniform(90, 230)))
        d = np.asarray(dots, float)[..., None] / 255
        color = color * (1 - d) + SAND_LIT * d

    rgba = np.dstack([np.clip(color, 0, 255), alpha * 255]).astype(np.uint8)
    return Image.fromarray(rgba, 'RGBA').resize((size, size), Image.LANCZOS)


def png_bytes(image):
    out = io.BytesIO()
    image.save(out, 'PNG', optimize=True)
    return out.getvalue()


def write_syso(path, images):
    """Simgeleri taşıyan .rsrc bölümlü COFF dosyası; go build onu exe'ye gömer."""
    icons = [(i + 1, img.width, png_bytes(img)) for i, img in enumerate(images)]
    group = struct.pack('<HHH', 0, 1, len(icons))
    for ident, size, data in icons:
        group += struct.pack('<BBBBHHIH', size % 256, size % 256, 0, 0, 1, 32, len(data), ident)

    tree = {3: {ident: data for ident, _, data in icons}, 14: {1: group}}  # RT_ICON, RT_GROUP_ICON
    leaves = [(t, i) for t in sorted(tree) for i in sorted(tree[t])]

    # düzen: kök dizin, tür dizinleri, dil dizinleri, veri kayıtları, veriler
    head = 16 + 8 * len(tree)
    type_at, offset = {}, head
    for t in sorted(tree):
        type_at[t] = offset
        offset += 16 + 8 * len(tree[t])
    lang_at = {leaf: offset + 24 * k for k, leaf in enumerate(leaves)}
    offset += 24 * len(leaves)
    entry_at = {leaf: offset + 16 * k for k, leaf in enumerate(leaves)}
    offset += 16 * len(leaves)

    directory = lambda count: struct.pack('<IIHHHH', 0, 0, 0, 0, 0, count)
    section = bytearray(directory(len(tree)))
    for t in sorted(tree):
        section += struct.pack('<II', t, 0x80000000 | type_at[t])
    for t in sorted(tree):
        section += directory(len(tree[t]))
        for i in sorted(tree[t]):
            section += struct.pack('<II', i, 0x80000000 | lang_at[(t, i)])
    for leaf in leaves:
        section += directory(1) + struct.pack('<II', 0x409, entry_at[leaf])
    relocations, blobs = [], bytearray()
    for t, i in leaves:
        data = tree[t][i]
        while (offset + len(blobs)) % 8:
            blobs += b'\0'
        relocations.append(len(section))
        section += struct.pack('<IIII', offset + len(blobs), len(data), 0, 0)
        blobs += data
    section += blobs
    while len(section) % 8:
        section += b'\0'

    raw_at = 20 + 40
    reloc_at = raw_at + len(section)
    symbols_at = reloc_at + 10 * len(relocations)
    out = bytearray(struct.pack('<HHIIIHH', 0x8664, 1, 0, symbols_at, 1, 0, 0))
    out += struct.pack('<8sIIIIIIHHI', b'.rsrc', 0, 0, len(section), raw_at, reloc_at, 0, len(relocations), 0, 0x40000040)
    out += section
    for where in relocations:
        out += struct.pack('<IIH', where, 0, 3)  # IMAGE_REL_AMD64_ADDR32NB
    out += struct.pack('<8sIhHBB', b'.rsrc', 0, 1, 0, 3, 0)
    out += struct.pack('<I', 4)  # boş dizgi tablosu
    Path(path).write_bytes(out)


def main():
    app = Path(__file__).resolve().parent.parent
    if sys.argv[1:2] == ['preview']:
        folder = Path(sys.argv[2])
        folder.mkdir(parents=True, exist_ok=True)
        sheet = Image.new('RGBA', (1860, 800), (236, 232, 226, 255))
        for k, mark in enumerate([mark_c, mark_plate, mark_dune]):
            x = 60 + k * 600
            sheet.alpha_composite(render(mark, 540), (x, 40))
            at = x + 40
            for size in (128, 64, 32, 16):
                sheet.alpha_composite(render(mark, size, bold=size <= 32), (at, 620 + (128 - size) // 2))
                at += size + 50
            ImageDraw.Draw(sheet).text((x + 262, 770), 'ABC'[k], fill=(60, 40, 30, 255))
        sheet.convert('RGB').save(folder / 'logo-taslaklari.png')
        return
    sizes = (16, 20, 24, 32, 40, 48, 64, 128, 256)
    images = [render(mark_c, s, bold=s <= 32) for s in sizes]
    write_syso(app / 'resource_windows_amd64.syso', images)
    render(mark_c, 256).save(app / 'web' / 'icon.png', optimize=True)
    render(mark_c, 1024).save(app / 'icon.png', optimize=True)


if __name__ == '__main__':
    main()
