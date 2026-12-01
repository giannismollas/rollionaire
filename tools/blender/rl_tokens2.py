"""tokens.glb, expansion set: 8 more player tokens for the shop.

Same conventions as rl_tokens.py: Blender Z up, front = -Y, vertical axis on
x=0,y=0, resting on z=0, inside the 0.8 x 1.0 x 0.8 envelope, PlayerColor on
a large visible area.  build_assets.py appends these nodes to tokens.glb after
the original twelve (rl_export.append_glb), so the original nodes stay
byte-for-byte unchanged.  Everything below is new code: helpers that the
original tokens use are only called, never modified.
"""
import math
import random

import numpy as np
from mathutils import Matrix, Vector

from rl_common import (DEG, TAU, add_bevel, apply_modifiers, arc, capsule, catmull_rom,
                       convex_hull, ensure_outward, extrude_outline, fillet, lathe, mesh_object,
                       rot_to, rounded_box, sd_box, sd_ellipsoid, sd_round_cone, sdf_grad,
                       sdf_mesh, sdf_raycast, smax, smin, transform, tube, uv_sphere)
from rl_tokens import closed_rounded_rect, finish, lathe_point, stick_on, surface_frame


# --------------------------------------------------------------------------
# helpers (new)
# --------------------------------------------------------------------------


def sd_ellipsoid_rot(P, c, radii, R):
    """Ellipsoid whose local axes are the columns of the 3x3 rotation R."""
    q = (P - np.asarray(c, dtype=float)) @ np.asarray(R, dtype=float)
    return sd_ellipsoid(q, (0.0, 0.0, 0.0), radii)


def raycast_many(sdf, origins, direction, iters=200):
    O = np.asarray(origins, dtype=float)
    d = np.asarray(direction, dtype=float)
    d = d / np.linalg.norm(d)
    t = np.zeros(len(O))
    for _ in range(iters):
        dist = sdf(O + t[:, None] * d)
        t += 0.85 * dist
        if np.all(np.abs(dist) < 1e-6):
            break
    return O + t[:, None] * d


def surface_path(sdf, xz, lift, y0=-1.2):
    """Project (x, z) pairs onto the front (-Y) of an SDF surface and lift them
    along the surface normal; returns a list of Vectors (for tube paths)."""
    O = np.array([(x, y0, z) for (x, z) in xz], dtype=float)
    H = raycast_many(sdf, O, (0.0, 1.0, 0.0))
    G = sdf_grad(sdf, H, 1e-4)
    N = G / np.linalg.norm(G, axis=1)[:, None]
    return [Vector(p) for p in H + N * lift]


def rope_ring(name, mats, R, r, z, segs=72, csegs=10, twist=14, amp=0.2):
    """Torus with two helically twisted strands (reads as rope)."""
    verts, faces = [], []
    for i in range(segs):
        ph = TAU * i / segs
        for j in range(csegs):
            ps = TAU * j / csegs
            rr = r * (1.0 + amp * math.cos(twist * ph + 2 * ps))
            rad = R + rr * math.cos(ps)
            verts.append((rad * math.cos(ph), rad * math.sin(ph), z + rr * math.sin(ps)))
    for i in range(segs):
        for j in range(csegs):
            a = i * csegs + j
            b = ((i + 1) % segs) * csegs + j
            c = ((i + 1) % segs) * csegs + (j + 1) % csegs
            d = i * csegs + (j + 1) % csegs
            faces.append((a, b, c, d))
    return ensure_outward(mesh_object(name, verts, faces, mats, smooth=True))


def coin(name, radius=0.07, half=0.012, rim=0.01, mats=('Gold',)):
    """Coin with a raised rim (axis +Z, centred on the origin)."""
    prof = fillet([(0.0, -half * 0.6), (radius - rim, -half * 0.6), (radius - rim * 0.7, -half),
                   (radius, -half), (radius, half), (radius - rim * 0.7, half),
                   (radius - rim, half * 0.6), (0.0, half * 0.6)],
                  [0, 0, 0, 0.006, 0.006, 0, 0, 0], max_seg_deg=45)
    return lathe(name, prof, list(mats), segs=24, sharp_angle=50)


def place(obj, mat4):
    transform(obj, mat4)
    return obj


def assign_by_center(obj, fn):
    """Per-face material slot from face centres: fn(centers (N,3)) -> slot indices."""
    me = obj.data
    cents = np.array([p.center[:] for p in me.polygons])
    me.polygons.foreach_set('material_index', np.asarray(fn(cents), dtype=np.int32))
    me.update()
    return obj


# --------------------------------------------------------------------------
# token_moneybag  ("Money Bags")
# --------------------------------------------------------------------------


def _bag_sdf(P):
    rho = np.sqrt(P[:, 0] ** 2 + P[:, 1] ** 2)
    th = np.arctan2(P[:, 1], P[:, 0])
    body = sd_ellipsoid(P, (0.0, 0.0, 0.33), (0.335, 0.31, 0.33))
    body = smax(body, -P[:, 2], 0.07)                    # sits flat on the ground
    neck = sd_round_cone(P, (0, 0, 0.5), (0, 0, 0.71), 0.17, 0.085)
    d = smin(body, neck, 0.08)
    w = np.clip(rho / 0.06, 0.0, 1.0)                     # no angular term on the axis
    crown = sd_ellipsoid(P, (0.0, 0.0, 0.8), (0.155, 0.155, 0.085)) - 0.02 * np.cos(8 * th) * w
    return smin(d, crown, 0.035)


def token_moneybag():
    sdf = _bag_sdf
    parts = [sdf_mesh('bag_body', sdf, (-0.4, -0.4, -0.02), (0.4, 0.4, 0.92), 0.0095,
                      ['PlayerColor'], target_tris=4800)]
    # gold rope tie with a knot and two hanging ends
    hit = sdf_raycast(sdf, (1.0, 0.0, 0.7), (-1.0, 0.0, 0.0))
    R = hit.x + 0.012
    parts.append(rope_ring('bag_rope', ['Gold'], R, 0.03, 0.7, segs=64, csegs=8))
    parts.append(uv_sphere('bag_knot', ['Gold'], center=(0.0, -(R + 0.022), 0.695),
                           radii=(0.042, 0.036, 0.04), segs=18, rings=10))
    for sx in (-1, 1):
        path = surface_path(sdf, [(sx * 0.012, 0.675), (sx * 0.045, 0.61), (sx * 0.07, 0.545),
                                  (sx * 0.082, 0.49)], 0.015)
        parts.append(tube('bag_rope_end', ['Gold'], path, 0.016, segs=10))
        end = surface_path(sdf, [(sx * 0.085, 0.465)], 0.022)[0]
        parts.append(uv_sphere('bag_tassel', ['Gold'], center=end, radii=(0.026,) * 3, segs=14,
                               rings=8))
    # big embossed "$" (rounded stroke following the sack surface)
    zc, rs = 0.33, 0.06
    s_pts = [(rs * math.cos(a * DEG), zc + rs + rs * math.sin(a * DEG))
             for a in np.linspace(32, 270, 14)]
    s_pts += [(rs * math.cos(a * DEG), zc - rs + rs * math.sin(a * DEG))
              for a in np.linspace(90, -148, 14)[1:]]
    parts.append(tube('bag_dollar_s', ['White'], surface_path(sdf, s_pts, 0.012), 0.021,
                      segs=12))
    bar = [(0.0, zc + t) for t in np.linspace(-0.168, 0.168, 9)]
    parts.append(tube('bag_dollar_bar', ['White'], surface_path(sdf, bar, 0.011), 0.016,
                      segs=10))
    # a little pile of coins at the front
    for (x, y, z, rx, ry) in ((0.215, -0.215, 0.012, 0.0, 0.0), (0.225, -0.2, 0.036, 0.0, 6.0),
                              (-0.235, -0.15, 0.07, 70.0, -20.0)):
        c = coin('bag_coin', 0.066, 0.012)
        place(c, Matrix.Translation((x, y, z)) @ Matrix.Rotation(ry * DEG, 4, 'Z') @
              Matrix.Rotation(rx * DEG, 4, 'X'))
        parts.append(c)
    return finish('token_moneybag', parts)


# --------------------------------------------------------------------------
# token_piggy  ("Piggy Bank")
# --------------------------------------------------------------------------

_EAR_R = {sx: np.array(Matrix.Rotation(sx * 22 * DEG, 3, 'Y') @ Matrix.Rotation(-35 * DEG, 3, 'X'))
          for sx in (-1, 1)}


def _pig_sdf(P):
    y, z = P[:, 1], P[:, 2]
    body = sd_ellipsoid(P, (0.0, 0.03, 0.36), (0.3, 0.345, 0.285))
    snout = sd_round_cone(P, (0, -0.27, 0.36), (0, -0.37, 0.36), 0.1, 0.095)
    snout = smax(snout, -0.395 - y, 0.02)                # flat nose disc
    d = smin(body, snout, 0.05)
    for sx in (-1, 1):
        ear = sd_ellipsoid_rot(P, (sx * 0.155, -0.11, 0.6), (0.07, 0.028, 0.09), _EAR_R[sx])
        d = smin(d, ear, 0.03)
        for ly in (-0.15, 0.17):
            leg = sd_round_cone(P, (sx * 0.155, ly, 0.16), (sx * 0.165, ly, 0.03), 0.066, 0.06)
            d = smin(d, leg, 0.04)
    d = smax(d, -z, 0.008)                               # flat feet
    slot = sd_box(P, (0.0, 0.05, 0.655), (0.085, 0.014, 0.05), 0.01)
    return smax(d, -slot, 0.01)                          # coin slot along X


def token_piggy():
    sdf = _pig_sdf
    parts = [sdf_mesh('pig_body', sdf, (-0.4, -0.43, -0.02), (0.4, 0.43, 0.72), 0.0095,
                      ['PlayerColor'], target_tris=5600)]
    for sx in (-1, 1):
        parts.append(stick_on(sdf, sx * 0.1, 0.5, (0.034, 0.022, 0.043), ['Ink'], 'pig_eye',
                              lift=0.002, segs=16, rings=10))
        parts.append(stick_on(sdf, sx * 0.1 - 0.012, 0.516, (0.011, 0.008, 0.012), ['White'],
                              'pig_glint', lift=0.021, segs=10, rings=6))
        parts.append(stick_on(sdf, sx * 0.19, 0.42, (0.046, 0.02, 0.028), ['piggy_Blush'],
                              'pig_blush', lift=-0.012, segs=14, rings=6))
        parts.append(stick_on(sdf, sx * 0.032, 0.36, (0.017, 0.012, 0.026), ['Ink'],
                              'pig_nostril', lift=-0.004, segs=12, rings=6))
    # curly tail at the back
    tail = []
    for k in range(16):
        t = k / 15
        a = 2.3 * math.pi * t
        rr = 0.032 * (1 - 0.35 * t)
        tail.append((rr * math.cos(a), 0.355 + 0.065 * t, 0.41 + rr * math.sin(a)))
    parts.append(tube('pig_tail', ['PlayerColor'], tail, 0.014, segs=10))
    # dark slot floor + gold coin half-way in
    parts.append(rounded_box('pig_slot', (0.16, 0.024, 0.012), 0.005, ['Ink'], m=1,
                             center=(0.0, 0.05, 0.612)))
    c = coin('pig_coin', 0.072, 0.012)
    place(c, Matrix.Translation((0.0, 0.05, 0.66)) @ rot_to((0, 1, 0)).to_4x4())
    parts.append(c)
    return finish('token_piggy', parts)


# --------------------------------------------------------------------------
# token_burger  ("Big Bite")
# --------------------------------------------------------------------------


def _cheese_sdf(P):
    q = P - np.array([0.0, 0.0, 0.214])
    c, s = math.cos(45 * DEG), math.sin(45 * DEG)
    xr = q[:, 0] * c - q[:, 1] * s
    yr = q[:, 0] * s + q[:, 1] * c
    rho = np.sqrt(q[:, 0] ** 2 + q[:, 1] ** 2)
    zz = q[:, 2] + 3.4 * np.maximum(0.0, rho - 0.25) ** 2      # corners droop
    d = sd_box(np.stack([xr, yr, zz], 1), (0, 0, 0), (0.275, 0.275, 0.011), 0.009)
    drip = sd_round_cone(P, (0.0, -0.372, 0.165), (0.0, -0.376, 0.112), 0.022, 0.017)
    return smin(d, drip, 0.015)


def _lettuce_sdf(P):
    rho = np.sqrt(P[:, 0] ** 2 + P[:, 1] ** 2)
    th = np.arctan2(P[:, 1], P[:, 0])
    wave = 0.012 * np.sin(11 * th + 0.6) * np.clip((rho - 0.15) / 0.2, 0.0, 1.0)
    slab = np.abs(P[:, 2] - (0.243 + wave)) - 0.011
    edge = rho - (0.372 + 0.016 * np.cos(17 * th + 1.1))
    return smax(slab, edge, 0.012)


def token_burger():
    parts = []
    bun = fillet([(0.0, 0.0), (0.3, 0.0), (0.345, 0.055), (0.34, 0.1), (0.29, 0.122),
                  (0.0, 0.126)], [0, 0.05, 0.035, 0.03, 0.02, 0], max_seg_deg=14)
    parts.append(lathe('burger_bun_low', bun, ['burger_Bun'], segs=48, sharp_angle=60))

    def lumpy(r, z, th):
        if r < 0.2:
            return r
        return r * (1.0 + 0.018 * math.sin(5 * th + 1.3) + 0.012 * math.sin(9 * th + 0.4)
                    + 0.008 * math.sin(14 * th + 2.1))

    patty = fillet([(0.0, 0.1), (0.33, 0.1), (0.356, 0.15), (0.33, 0.2), (0.0, 0.205)],
                   [0, 0.035, 0.04, 0.035, 0], max_seg_deg=14)
    parts.append(lathe('burger_patty', patty, ['burger_Patty'], segs=56, radial_fn=lumpy,
                       sharp_angle=None))
    parts.append(sdf_mesh('burger_cheese', _cheese_sdf, (-0.42, -0.42, 0.09), (0.42, 0.42, 0.24),
                          0.006, ['burger_Cheese'], target_tris=1800))
    parts.append(sdf_mesh('burger_lettuce', _lettuce_sdf, (-0.4, -0.4, 0.21), (0.4, 0.4, 0.28),
                          0.0055, ['burger_Lettuce'], target_tris=1250,
                          keep_fn=lambda C: np.sqrt(C[:, 0] ** 2 + C[:, 1] ** 2) > 0.27))
    # top bun in the player's colour, sesame seeds on top
    A, H, Z0 = 0.352, 0.265, 0.29
    top = fillet([(0.0, 0.248), (0.31, 0.248), (A, Z0)], [0, 0.04, 0], max_seg_deg=14)[:-1]
    top += [(A * math.cos(p * DEG), Z0 + H * math.sin(p * DEG)) for p in np.linspace(0, 90, 21)]
    top[-1] = (0.0, Z0 + H)
    parts.append(lathe('burger_bun_top', top, ['PlayerColor'], segs=56, sharp_angle=None))
    rng = random.Random(808)
    placed = []
    tries = 0
    while len(placed) < 15 and tries < 3000:
        tries += 1
        th = rng.uniform(0, TAU)
        ph = rng.uniform(24, 78) * DEG
        p = Vector((A * math.cos(ph) * math.cos(th), A * math.cos(ph) * math.sin(th),
                    Z0 + H * math.sin(ph)))
        if any((p - q).length < 0.075 for q in placed) or (p.x > -0.02 and p.y > -0.04 and
                                                           abs(p.x - 0.05) < 0.05 and
                                                           abs(p.y - 0.03) < 0.05):
            continue
        placed.append(p)
        n = Vector((p.x / A ** 2, p.y / A ** 2, (p.z - Z0) / H ** 2)).normalized()
        a = rng.uniform(0, TAU)
        up = Vector((math.cos(a), math.sin(a), 0.3))
        parts.append(uv_sphere('burger_seed', ['White'], center=p + n * 0.002,
                               radii=(0.012, 0.0075, 0.021), segs=8, rings=5,
                               rot=surface_frame(n, up)))
    # cocktail pick with a little flag
    px, py = 0.05, 0.03
    parts.append(capsule('burger_pick', ['burger_Pick'], (px, py, 0.4), (px, py, 0.835), 0.009,
                         segs=10, rings=2))
    parts.append(uv_sphere('burger_pick_ball', ['Gold'], center=(px, py, 0.85),
                           radii=(0.02,) * 3, segs=14, rings=8))
    flag = extrude_outline('burger_flag', [(0.0, 0.0), (0.125, 0.0), (0.103, 0.032),
                                           (0.125, 0.064), (0.0, 0.064)], 0.012,
                           ['PlayerColor'], bevel=0.004, segments=2)
    place(flag, Matrix.Translation((px + 0.004, py, 0.735)))
    parts.append(flag)
    return finish('token_burger', parts)


# --------------------------------------------------------------------------
# token_gamepad  ("Player One")
# --------------------------------------------------------------------------

PAD_T = 0.15
PAD_TILT = -14.0          # degrees about X: top leans back (+Y), face looks up-front


def _cap2(x, z, ax, az, bx, bz, r):
    px, pz = x - ax, z - az
    bxv, bzv = bx - ax, bz - az
    h = np.clip((px * bxv + pz * bzv) / (bxv * bxv + bzv * bzv), 0.0, 1.0)
    return np.sqrt((px - h * bxv) ** 2 + (pz - h * bzv) ** 2) - r


def _pad2d(x, z):
    rr = 0.09
    qx = np.abs(x) - (0.2 - rr)
    qz = np.abs(z) - (0.125 - rr)
    rect = (np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qz, 0) ** 2)
            + np.minimum(np.maximum(qx, qz), 0) - rr)
    grips = np.minimum(_cap2(x, z, -0.2, 0.0, -0.215, -0.1, 0.165),
                       _cap2(x, z, 0.2, 0.0, 0.215, -0.1, 0.165))
    return smin(rect, grips, 0.07)


def _pad_sdf(P):
    """Controller body in its local frame: x right, z up, front face at y=-PAD_T/2."""
    rr = 0.055
    wx = _pad2d(P[:, 0], P[:, 2]) + rr
    wy = np.abs(P[:, 1]) - (PAD_T / 2 - rr)
    return (np.minimum(np.maximum(wx, wy), 0)
            + np.sqrt(np.maximum(wx, 0) ** 2 + np.maximum(wy, 0) ** 2) - rr)


def token_gamepad():
    local = []
    local.append(sdf_mesh('pad_body', _pad_sdf, (-0.4, -0.09, -0.29), (0.4, 0.09, 0.19), 0.0075,
                          ['PlayerColor'], target_tris=5200))
    fy = -PAD_T / 2
    a, L = 0.018, 0.054
    cross = [(-a, -L), (a, -L), (a, -a), (L, -a), (L, a), (a, a), (a, L), (-a, L), (-a, a),
             (-L, a), (-L, -a), (-a, -a)]
    dpad = extrude_outline('pad_dpad', [(x - 0.2, z - 0.01) for (x, z) in cross], 0.036, ['Ink'],
                           bevel=0.008, segments=2)
    place(dpad, Matrix.Translation((0, fy, 0)))
    local.append(dpad)
    for (dx, dz, mat) in ((0.0, 0.056, 'gamepad_Yellow'), (0.056, 0.0, 'gamepad_Red'),
                          (0.0, -0.056, 'gamepad_Green'), (-0.056, 0.0, 'gamepad_Blue')):
        local.append(uv_sphere('pad_button', [mat], center=(0.2 + dx, fy - 0.004, -0.01 + dz),
                               radii=(0.03, 0.022, 0.03), segs=18, rings=10))
    for sx in (-1, 1):
        x0 = sx * 0.045
        local.append(capsule('pad_select', ['Ink'], (x0 - 0.016, fy - 0.003, -0.048),
                             (x0 + 0.016, fy - 0.003, -0.03), 0.011, segs=10, rings=2))
        local.append(rounded_box('pad_bumper', (0.13, 0.075, 0.05), 0.022, ['Ink'], m=2,
                                 center=(sx * 0.205, 0.0, 0.148)))
    # back strut of the chrome stand, built in the pad frame so it touches the back face
    local.append(rounded_box('pad_strut', (0.12, 0.035, 0.34), 0.015, ['Chrome'], m=1,
                             center=(0.0, PAD_T / 2 + 0.0175 - 0.004, -0.14)))
    M = Matrix.Translation((0.0, 0.0, 0.398)) @ Matrix.Rotation(PAD_TILT * DEG, 4, 'X')
    parts = [place(o, M) for o in local]
    # chrome display stand pedestal under the grips
    parts.append(rounded_box('pad_stand', (0.5, 0.26, 0.122), 0.035, ['Chrome'], m=2,
                             center=(0.0, 0.0, 0.061)))
    return finish('token_gamepad', parts)


# --------------------------------------------------------------------------
# token_balloon  ("Up & Away")
# --------------------------------------------------------------------------

GORES = 12


def token_balloon():
    parts = []
    side = catmull_rom([(0.06, 0.315), (0.085, 0.345), (0.15, 0.415), (0.225, 0.49),
                        (0.282, 0.575), (0.308, 0.665), (0.31, 0.75), (0.29, 0.835),
                        (0.24, 0.91), (0.155, 0.965), (0.06, 0.993)], samples=4)
    prof = [(0.0, 0.315)] + side + [(0.0, 1.0)]

    def pumpkin(r, z, th):
        u = (th * GORES / TAU) % 1.0
        w = min(1.0, max(0.0, (z - 0.33) / 0.12)) * min(1.0, max(0.0, (0.995 - z) / 0.07))
        return r * (1.0 + 0.04 * math.sin(math.pi * u) ** 0.7 * w)

    env = lathe('balloon_envelope', prof, ['PlayerColor', 'White'], segs=GORES * 4,
                radial_fn=pumpkin, sharp_angle=None)

    def gore_mats(C):
        th = np.arctan2(C[:, 1], C[:, 0]) % TAU
        g = np.floor(th * GORES / TAU).astype(int) % 2
        g[(C[:, 2] > 0.955) | (C[:, 2] < 0.37)] = 0      # crown + skirt in the player colour
        return g

    parts.append(assign_by_center(env, gore_mats))
    # load ring, burner and a little flame
    parts.append(lathe('balloon_ring', closed_rounded_rect(0.045, 0.07, 0.3, 0.318, 0.006, 30),
                       ['Chrome'], segs=24, closed=True, sharp_angle=None))
    parts.append(lathe('balloon_burner', fillet([(0.0, 0.235), (0.034, 0.235), (0.038, 0.262),
                                                 (0.0, 0.266)], [0, 0.006, 0.006, 0]),
                       ['Chrome'], segs=18, sharp_angle=50))
    flame = [(0.0, 0.262)] + catmull_rom([(0.018, 0.268), (0.022, 0.282), (0.012, 0.302)],
                                         samples=3) + [(0.0, 0.318)]
    parts.append(lathe('balloon_flame', flame, ['Emissive'], segs=14, sharp_angle=None))
    # basket with woven bands and a rim
    parts.append(rounded_box('balloon_basket', (0.19, 0.19, 0.15), 0.03, ['balloon_Basket'], m=2,
                             center=(0.0, 0.0, 0.075)))
    for zb in (0.048, 0.098):
        parts.append(rounded_box('balloon_band', (0.197, 0.197, 0.014), 0.007, ['balloon_Rope'],
                                 m=1, center=(0.0, 0.0, zb)))
    parts.append(rounded_box('balloon_rim', (0.215, 0.215, 0.03), 0.013, ['balloon_Rope'], m=2,
                             center=(0.0, 0.0, 0.155)))
    # ropes from the basket corners to the envelope
    for k in range(4):
        a = (45 + 90 * k) * DEG
        c0 = Vector((0.08 * math.cos(a) * math.sqrt(2), 0.08 * math.sin(a) * math.sqrt(2), 0.165))
        r1 = 0.125
        c1 = Vector((r1 * math.cos(a), r1 * math.sin(a), 0.41))
        parts.append(tube('balloon_rope', ['balloon_Rope'], [c0, (c0 + c1) / 2, c1], 0.0075,
                          segs=6))
        parts.append(tube('balloon_strut', ['balloon_Rope'],
                          [c0 + (Vector((0, 0, 0.0))), Vector((0.03 * math.cos(a),
                                                               0.03 * math.sin(a), 0.25))],
                          0.005, segs=6))
    return finish('token_balloon', parts)


# --------------------------------------------------------------------------
# token_lighthouse  ("Beacon")
# --------------------------------------------------------------------------


def _tower_r(z):
    return 0.13 + 0.06 * max(0.0, (0.67 - z) / 0.6) ** 1.15


def token_lighthouse():
    parts = []
    bands = [0.07, 0.2, 0.32, 0.44, 0.56, 0.67]          # P / W / P / W / P from the bottom
    zs = []
    for z0, z1 in zip(bands[:-1], bands[1:]):
        zs += list(np.linspace(z0, z1, 4)[:-1])
    zs.append(bands[-1])
    side = [(_tower_r(z), z) for z in zs]
    prof = [(0.0, 0.07)] + side + [(0.0, 0.67)]
    seg_mats = []
    for (ra, za), (rb, zb) in zip(prof[:-1], prof[1:]):
        zm = (za + zb) / 2
        band = sum(1 for b in bands[1:-1] if zm > b)
        seg_mats.append(0 if band % 2 == 0 else 1)
    parts.append(lathe('lh_tower', prof, ['PlayerColor', 'White'], segs=40, seg_mats=seg_mats,
                       sharp_angle=50))
    # gallery deck + railing (Ink)
    parts.append(lathe('lh_gallery', fillet([(0.0, 0.662), (0.205, 0.662), (0.205, 0.692),
                                             (0.0, 0.692)], [0, 0.01, 0.01, 0], max_seg_deg=20),
                       ['Ink'], segs=40, sharp_angle=50))
    parts.append(lathe('lh_rail', closed_rounded_rect(0.188, 0.2, 0.752, 0.764, 0.005, 45),
                       ['Ink'], segs=40, closed=True, sharp_angle=None))
    for k in range(10):
        a = (k * 36 + 18) * DEG
        parts.append(capsule('lh_post', ['Ink'], (0.194 * math.cos(a), 0.194 * math.sin(a), 0.69),
                             (0.194 * math.cos(a), 0.194 * math.sin(a), 0.758), 0.0065, segs=6,
                             rings=2))
    # lantern room: glass, frame, glowing light
    parts.append(lathe('lh_glass', [(0.0, 0.69), (0.1, 0.69), (0.1, 0.835), (0.0, 0.835)],
                       ['Glass'], segs=32, sharp_angle=40))
    for zr in (0.698, 0.83):
        parts.append(lathe('lh_frame_ring', closed_rounded_rect(0.092, 0.112, zr - 0.012,
                                                                zr + 0.012, 0.005, 45),
                           ['Ink'], segs=32, closed=True, sharp_angle=None))
    for k in range(4):
        a = (45 + 90 * k) * DEG
        parts.append(capsule('lh_mullion', ['Ink'], (0.103 * math.cos(a), 0.103 * math.sin(a), 0.7),
                             (0.103 * math.cos(a), 0.103 * math.sin(a), 0.83), 0.008, segs=6,
                             rings=2))
    parts.append(uv_sphere('lh_light', ['Emissive'], center=(0.0, 0.0, 0.765), radii=(0.052,) * 3,
                           segs=18, rings=10))
    roof = fillet([(0.0, 0.828), (0.128, 0.828), (0.132, 0.842)], [0, 0.008, 0],
                  max_seg_deg=20)[:-1]
    roof += catmull_rom([(0.132, 0.842), (0.108, 0.878), (0.062, 0.914), (0.0, 0.934)], samples=4)
    parts.append(lathe('lh_roof', roof, ['PlayerColor'], segs=40, sharp_angle=None))
    parts.append(capsule('lh_finial_stem', ['Gold'], (0, 0, 0.925), (0, 0, 0.952), 0.008, segs=8,
                         rings=2))
    parts.append(uv_sphere('lh_finial', ['Gold'], center=(0, 0, 0.958), radii=(0.022,) * 3,
                           segs=12, rings=8))
    # door + two little windows on the front
    door_w, door_h, z0 = 0.075, 0.115, 0.118
    rr = door_w / 2
    outline = ([(-rr, z0), (rr, z0), (rr, z0 + door_h - rr)] +
               arc((0.0, z0 + door_h - rr), rr, 0, 180, 8)[1:])
    door = extrude_outline('lh_door', outline, 0.03, ['Ink'], bevel=0.006, segments=2)
    place(door, Matrix.Translation((0.0, -_tower_r(0.14) + 0.004, 0.0)))
    parts.append(door)
    for z in (0.38, 0.53):
        p, n = lathe_point(side, z, -math.pi / 2)
        parts.append(uv_sphere('lh_window', ['Ink'], center=p + n * 0.001,
                               radii=(0.022, 0.011, 0.033), segs=14, rings=8,
                               rot=surface_frame(n)))
    # rocky base (seeded faceted rocks, same style as the board rocks)
    rng = random.Random(9001)

    def rock(name, c, radii, n_pts=14, flat=0.0):
        pts = []
        for i in range(n_pts):
            yy = 1 - 2 * (i + 0.5) / n_pts
            rr2 = math.sqrt(max(0.0, 1 - yy * yy))
            ang = i * 2.39996 + rng.uniform(-0.3, 0.3)
            s = rng.uniform(0.85, 1.0)
            p = Vector((rr2 * math.cos(ang) * radii[0], rr2 * math.sin(ang) * radii[1],
                        yy * radii[2])) * s + Vector(c)
            p.z = max(p.z, flat)
            pts.append(p)
        o = convex_hull(name, pts, ['lighthouse_Rock'], smooth=True, merge_angle=4.0)
        o.data.set_sharp_from_angle(angle=10 * DEG)
        add_bevel(o, 0.012, segments=2, angle=8, profile=0.55)
        apply_modifiers(o)
        return o

    parts.append(rock('lh_rock_base', (0.0, 0.0, 0.04), (0.29, 0.27, 0.075), n_pts=18))
    for k, (ang, dist, size) in enumerate(((200, 0.27, 0.09), (250, 0.3, 0.07), (320, 0.28, 0.085),
                                           (30, 0.29, 0.075), (110, 0.27, 0.09))):
        a = ang * DEG
        parts.append(rock('lh_rock', (dist * math.cos(a), dist * math.sin(a), 0.035),
                          (size, size * 0.9, size * 0.75)))
    return finish('token_lighthouse', parts)


# --------------------------------------------------------------------------
# token_octopus  ("Inky")
# --------------------------------------------------------------------------

_ARM_PATH = [(0.09, 0.22), (0.17, 0.12), (0.245, 0.068), (0.3, 0.058), (0.348, 0.078),
             (0.372, 0.125), (0.358, 0.172), (0.322, 0.188), (0.297, 0.166), (0.302, 0.138)]
_ARM_RAD = [0.072, 0.064, 0.055, 0.046, 0.039, 0.033, 0.028, 0.024, 0.021, 0.019]


def _octo_sdf(P):
    head = sd_ellipsoid(P, (0.0, 0.015, 0.5), (0.255, 0.245, 0.29))
    skirt = sd_ellipsoid(P, (0.0, 0.0, 0.25), (0.215, 0.215, 0.14))
    d = smin(head, skirt, 0.09)
    arms = np.full(len(P), 10.0)
    for k in range(8):
        a = (k * 45 + 22.5) * DEG
        ca, sa = math.cos(a), math.sin(a)
        u = P[:, 0] * ca + P[:, 1] * sa
        v = -P[:, 0] * sa + P[:, 1] * ca
        m = (u > 0.0) & (u < 0.46) & (np.abs(v) < 0.11) & (P[:, 2] < 0.34)
        if not m.any():
            continue
        Q = P[m]
        da = np.full(len(Q), 10.0)
        for i in range(len(_ARM_PATH) - 1):
            (r0, z0), (r1, z1) = _ARM_PATH[i], _ARM_PATH[i + 1]
            da = np.minimum(da, sd_round_cone(Q, (r0 * ca, r0 * sa, z0), (r1 * ca, r1 * sa, z1),
                                              _ARM_RAD[i], _ARM_RAD[i + 1]))
        arms[m] = np.minimum(arms[m], da)
    return smin(d, arms, 0.06)


def token_octopus():
    sdf = _octo_sdf
    parts = [sdf_mesh('octo_body', sdf, (-0.42, -0.42, -0.01), (0.42, 0.42, 0.81), 0.0085,
                      ['PlayerColor'], target_tris=7000)]
    for sx in (-1, 1):
        parts.append(stick_on(sdf, sx * 0.1, 0.52, (0.06, 0.035, 0.078), ['Ink'], 'octo_eye',
                              lift=0.002))
        parts.append(stick_on(sdf, sx * 0.1 - 0.02, 0.555, (0.02, 0.012, 0.023), ['White'],
                              'octo_glint', lift=0.03, segs=12, rings=8))
        parts.append(stick_on(sdf, sx * 0.1 + 0.022, 0.49, (0.009, 0.006, 0.01), ['White'],
                              'octo_glint2', lift=0.031, segs=8, rings=6))
        parts.append(stick_on(sdf, sx * 0.188, 0.43, (0.046, 0.02, 0.026), ['octopus_Blush'],
                              'octo_blush', lift=-0.012, segs=14, rings=6))
    smile = [(0.034 * math.sin(a * DEG), 0.432 - 0.014 * math.cos(a * DEG))
             for a in np.linspace(-60, 60, 7)]
    parts.append(tube('octo_smile', ['Ink'], surface_path(sdf, smile, 0.002), 0.0065, segs=8))
    return finish('token_octopus', parts)


# --------------------------------------------------------------------------
# token_trophy  ("Champion's Cup")
# --------------------------------------------------------------------------


def token_trophy():
    parts = []
    # stepped base in the player's colour with a gold trim and plaque
    parts.append(rounded_box('trophy_base1', (0.56, 0.56, 0.12), 0.032, ['PlayerColor'], m=2,
                             center=(0.0, 0.0, 0.06)))
    parts.append(rounded_box('trophy_trim', (0.47, 0.47, 0.022), 0.008, ['Gold'], m=1,
                             center=(0.0, 0.0, 0.131)))
    parts.append(rounded_box('trophy_base2', (0.44, 0.44, 0.12), 0.028, ['PlayerColor'], m=2,
                             center=(0.0, 0.0, 0.2)))
    parts.append(rounded_box('trophy_plaque', (0.22, 0.02, 0.06), 0.008, ['Gold'], m=1,
                             center=(0.0, -0.22, 0.2)))
    DZ = 0.038                                            # cup sits on the taller base
    # gold foot, stem and knot
    foot = fillet([(0.0, 0.222), (0.135, 0.222), (0.135, 0.248), (0.06, 0.275), (0.036, 0.33),
                   (0.036, 0.37), (0.0, 0.37)], [0, 0.012, 0.012, 0.03, 0.02, 0, 0],
                  max_seg_deg=20)
    parts.append(lathe('trophy_foot', [(r, z + DZ) for (r, z) in foot], ['Gold'], segs=32,
                       sharp_angle=50))
    parts.append(uv_sphere('trophy_knot', ['Gold'], center=(0, 0, 0.398 + DZ),
                           radii=(0.056, 0.056, 0.05), segs=20, rings=10))
    # hollow bowl
    outer = catmull_rom([(0.034, 0.42), (0.05, 0.47), (0.11, 0.52), (0.18, 0.585), (0.228, 0.67),
                         (0.25, 0.76), (0.258, 0.84), (0.262, 0.89)], samples=3)
    rim = fillet([(0.262, 0.89), (0.282, 0.905), (0.276, 0.922), (0.248, 0.918)],
                 [0, 0.01, 0.008, 0], max_seg_deg=25)
    inner = catmull_rom([(0.248, 0.918), (0.243, 0.85), (0.232, 0.77), (0.205, 0.69),
                         (0.15, 0.63), (0.0, 0.6)], samples=3)
    bowl = [(0.0, 0.42)] + outer + rim[1:] + inner[1:]
    parts.append(lathe('trophy_bowl', [(r, z + DZ) for (r, z) in bowl], ['Gold'], segs=44,
                       sharp_angle=60))
    # two loop handles
    for sx in (-1, 1):
        path = catmull_rom([(0.235, 0.83), (0.31, 0.85), (0.355, 0.81), (0.362, 0.74),
                            (0.33, 0.67), (0.27, 0.63), (0.2, 0.6)], samples=3)
        parts.append(tube('trophy_handle', ['Gold'], [(sx * x, 0.0, z + DZ) for (x, z) in path],
                          0.022, segs=10))
    # wide ribbon band, rosette and tails in the player's colour

    def r_out(z):
        zs = np.array([p[1] for p in outer]) + DZ
        rs = np.array([p[0] for p in outer])
        return float(np.interp(z, zs, rs))

    z1, z2 = 0.638 + DZ, 0.738 + DZ
    zm = (z1 + z2) / 2
    band = fillet([(r_out(zm) + 0.013, zm), (r_out(z2) + 0.013, z2), (r_out(z2) - 0.004, z2),
                   (r_out(z1) - 0.004, z1), (r_out(z1) + 0.013, z1), (r_out(zm) + 0.013, zm)],
                  [0, 0.005, 0.005, 0.005, 0.005, 0], max_seg_deg=30)[:-1]
    parts.append(lathe('trophy_ribbon', band, ['PlayerColor'], segs=44, closed=True,
                       sharp_angle=None))
    yr = -(r_out(zm) + 0.023)

    def ruffle(r, z, th):
        return r * (1.0 + 0.1 * math.cos(12 * th)) if r > 0.03 else r

    ros = lathe('trophy_rosette', fillet([(0.0, -0.012), (0.08, -0.012), (0.08, 0.012),
                                          (0.0, 0.012)], [0, 0.008, 0.008, 0], max_seg_deg=30),
                ['PlayerColor'], segs=36, radial_fn=ruffle, sharp_angle=None)
    place(ros, Matrix.Translation((0.0, yr, zm)) @ rot_to((0, -1, 0)).to_4x4())
    parts.append(ros)
    parts.append(uv_sphere('trophy_rosette_button', ['Gold'], center=(0.0, yr - 0.012, zm),
                           radii=(0.034, 0.034, 0.014), segs=16, rings=8, rot=rot_to((0, -1, 0))))
    tail = [(-0.03, -0.21), (0.0, -0.184), (0.03, -0.21), (0.03, 0.0), (-0.03, 0.0)]
    for sx in (-1, 1):
        t = extrude_outline('trophy_tail', tail, 0.012, ['PlayerColor'], bevel=0.004, segments=2)
        place(t, Matrix.Translation((sx * 0.026, yr + 0.004, zm - 0.01)) @
              Matrix.Rotation(sx * 16 * DEG, 4, 'Y'))
        parts.append(t)
    return finish('token_trophy', parts)


BUILDERS = [
    ('token_moneybag', token_moneybag),
    ('token_piggy', token_piggy),
    ('token_burger', token_burger),
    ('token_gamepad', token_gamepad),
    ('token_balloon', token_balloon),
    ('token_lighthouse', token_lighthouse),
    ('token_octopus', token_octopus),
    ('token_trophy', token_trophy),
]
