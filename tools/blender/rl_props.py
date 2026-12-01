"""props.glb: environment decoration around the board (soft-clay style).

Blender space: Z up, front = -Y.  Bottom-centre origin except `cloud`
(centre origin).  `flag` keeps its pole on the origin.
"""
import math
import random

import numpy as np
from mathutils import Matrix, Vector

from rl_common import (DEG, TAU, add_bevel, apply_modifiers, assemble, convex_hull,
                       ensure_outward, fillet, lathe, mesh_object, sd_sphere, sdf_mesh, smax,
                       smin, uv_sphere)

COL = 'props'


def _blob_union(spheres, k):
    def sdf(P):
        d = None
        for (c, r) in spheres:
            s = sd_sphere(P, c, r)
            d = s if d is None else smin(d, s, k)
        return d
    return sdf


def tree_round():
    parts = []
    trunk = fillet([(0.0, 0.0), (0.16, 0.0), (0.122, 0.04), (0.098, 0.13), (0.088, 0.45),
                    (0.08, 0.62), (0.0, 0.62)], [0, 0.035, 0.035, 0.06, 0.0, 0.0, 0],
                   max_seg_deg=20)
    parts.append(lathe('tree_trunk', trunk, ['Trunk'], segs=18, sharp_angle=60))
    spheres = [((0.0, 0.0, 0.94), 0.37), ((0.21, 0.08, 0.8), 0.25), ((-0.21, -0.06, 0.82), 0.26),
               ((0.04, -0.22, 0.81), 0.23), ((-0.06, 0.22, 0.84), 0.23),
               ((0.05, 0.0, 1.16), 0.21)]
    sdf = _blob_union(spheres, 0.09)
    parts.append(sdf_mesh('tree_canopy', sdf, (-0.5, -0.5, 0.5), (0.5, 0.5, 1.42), 0.012,
                          ['Foliage'], target_tris=2300))
    return assemble('tree_round', parts, COL, origin='bottom')


def tree_pine():
    parts = []
    trunk = fillet([(0.0, 0.0), (0.11, 0.0), (0.08, 0.035), (0.066, 0.12), (0.06, 0.4),
                    (0.0, 0.4)], [0, 0.025, 0.03, 0.03, 0, 0], max_seg_deg=20)
    parts.append(lathe('pine_trunk', trunk, ['Trunk'], segs=16, sharp_angle=60))
    tiers = [(0.26, 0.47, 0.62, 0.0), (0.62, 0.385, 0.54, 0.4), (0.94, 0.29, 0.58, 0.9)]
    for (z0, R, H, ph) in tiers:
        prof = fillet([(0.0, z0 + 0.05), (R - 0.06, z0 + 0.005), (R, z0 + 0.045),
                       (R * 0.5, z0 + H * 0.52), (0.0, z0 + H)],
                      [0, 0.02, 0.045, 0.06, 0], max_seg_deg=22)

        def scallop(r, z, th, z0=z0, ph=ph, R=R):
            w = max(0.0, 1.0 - (z - z0) / 0.16)
            return r * (1.0 + 0.055 * w * math.cos(9 * th + ph))

        parts.append(lathe('pine_tier', prof, ['Foliage'], segs=34, radial_fn=scallop,
                           sharp_angle=None))
    return assemble('tree_pine', parts, COL, origin='bottom')


def bush():
    spheres = [((0.0, 0.0, 0.23), 0.26), ((0.22, 0.05, 0.17), 0.19), ((-0.21, -0.04, 0.18), 0.2),
               ((0.05, -0.2, 0.16), 0.17), ((-0.05, 0.2, 0.17), 0.18), ((0.08, 0.02, 0.36), 0.15)]
    base = _blob_union(spheres, 0.07)

    def sdf(P):
        return smax(base(P), -P[:, 2], 0.03)

    body = sdf_mesh('bush_body', sdf, (-0.45, -0.42, -0.02), (0.45, 0.42, 0.55), 0.01,
                    ['Foliage'], target_tris=2000)
    return assemble('bush', [body], COL, origin='bottom')


def rock():
    rng = random.Random(4242)
    pts = []
    radii = (0.4, 0.33, 0.32)
    for i in range(22):
        # Fibonacci-ish directions with seeded jitter -> chunky, even facets
        y = 1 - 2 * (i + 0.5) / 22
        r = math.sqrt(max(0.0, 1 - y * y))
        a = i * 2.39996 + rng.uniform(-0.25, 0.25)
        d = Vector((r * math.cos(a), r * math.sin(a), y))
        s = rng.uniform(0.86, 1.0)
        p = Vector((d.x * radii[0], d.y * radii[1], d.z * radii[2])) * s
        p.z = max(p.z, -0.12)
        pts.append(p)
    obj = convex_hull('rock_body', pts, ['Rock'], smooth=True, merge_angle=4.0)
    obj.data.set_sharp_from_angle(angle=10 * DEG)
    add_bevel(obj, 0.035, segments=3, angle=8, profile=0.55)
    apply_modifiers(obj)
    # scale to ~0.5 tall
    zs = [v.co.z for v in obj.data.vertices]
    s = 0.5 / (max(zs) - min(zs))
    obj.data.transform(Matrix.Scale(s, 4))
    return assemble('rock', [obj], COL, origin='bottom')


def cloud():
    spheres = [((-0.64, 0.0, -0.03), 0.33), ((-0.27, 0.04, 0.11), 0.44), ((0.2, -0.04, 0.15), 0.46),
               ((0.61, 0.02, -0.01), 0.34), ((0.0, -0.23, -0.04), 0.3), ((-0.1, 0.24, -0.02), 0.3),
               ((0.42, 0.18, 0.02), 0.27)]
    base = _blob_union(spheres, 0.12)

    def sdf(P):
        return smax(base(P), -0.2 - P[:, 2], 0.1)

    body = sdf_mesh('cloud_body', sdf, (-1.05, -0.6, -0.3), (1.05, 0.6, 0.7), 0.018,
                    ['Cloud'], target_tris=2600)
    obj = assemble('cloud', [body], COL, origin='center')
    pts = np.array([v.co[:] for v in obj.data.vertices])
    s = 2.0 / (pts[:, 0].max() - pts[:, 0].min())
    obj.data.transform(Matrix.Scale(s, 4))
    return obj


def flag():
    parts = []
    pole = fillet([(0.0, 0.0), (0.062, 0.0), (0.062, 0.02), (0.02, 0.034), (0.013, 0.05),
                   (0.013, 0.565), (0.0, 0.565)], [0, 0.012, 0.01, 0.012, 0.008, 0, 0],
                  max_seg_deg=20)
    parts.append(lathe('flag_pole', pole, ['Chrome'], segs=16, sharp_angle=50))
    parts.append(uv_sphere('flag_finial', ['Chrome'], center=(0, 0, 0.574), radii=(0.026,) * 3,
                           segs=14, rings=8))
    # pennant: triangular cloth with a gentle wave, given thickness by two offset skins
    nu, nv = 12, 5
    L, z_lo, z_hi = 0.33, 0.36, 0.55
    th = 0.006
    verts, faces = [], []

    def cloth_pt(u, v):
        x = 0.012 + L * u
        zc = (z_lo + z_hi) / 2 + 0.015 * u
        half = (z_hi - z_lo) / 2 * (1 - u) + 0.009 * u      # small blunt tip, no degeneracy
        z = zc + half * (2 * v - 1)
        y = 0.028 * math.sin(TAU * 0.85 * u + 0.4) * u - 0.012 * math.sin(math.pi * v) * u
        return Vector((x, y, z))

    grid = []
    for i in range(nu + 1):
        u = i / nu
        row = []
        for j in range(nv + 1):
            v = j / nv
            p = cloth_pt(u, v)
            du = (cloth_pt(min(1, u + 0.01), v) - cloth_pt(max(0, u - 0.01), v))
            dv = (cloth_pt(u, min(1, v + 0.01)) - cloth_pt(u, max(0, v - 0.01)))
            n = du.cross(dv)
            n = n.normalized() if n.length > 1e-9 else Vector((0, -1, 0))
            row.append((p, n))
        grid.append(row)
    idx = {}
    for side, sgn in ((0, 1), (1, -1)):
        for i in range(nu + 1):
            for j in range(nv + 1):
                p, n = grid[i][j]
                taper = 1.0 - 0.6 * (i / nu)
                idx[(side, i, j)] = len(verts)
                verts.append(tuple(p + n * th * taper * sgn))
    for i in range(nu):
        for j in range(nv):
            a, b, c, d = (0, i, j), (0, i + 1, j), (0, i + 1, j + 1), (0, i, j + 1)
            faces.append((idx[a], idx[b], idx[c], idx[d]))
            a, b, c, d = (1, i, j), (1, i, j + 1), (1, i + 1, j + 1), (1, i + 1, j)
            faces.append((idx[a], idx[b], idx[c], idx[d]))
    # rims: bottom (j=0), top (j=nv), hoist (i=0); the tip (i=nu) collapses
    for i in range(nu):
        faces.append((idx[(0, i, 0)], idx[(1, i, 0)], idx[(1, i + 1, 0)], idx[(0, i + 1, 0)]))
        faces.append((idx[(0, i, nv)], idx[(0, i + 1, nv)], idx[(1, i + 1, nv)], idx[(1, i, nv)]))
    for j in range(nv):
        faces.append((idx[(0, 0, j)], idx[(0, 0, j + 1)], idx[(1, 0, j + 1)], idx[(1, 0, j)]))
        faces.append((idx[(0, nu, j)], idx[(1, nu, j)], idx[(1, nu, j + 1)], idx[(0, nu, j + 1)]))
    cloth = mesh_object('flag_cloth', verts, faces, ['PlayerColor'], smooth=True,
                        sharp_angle=60)
    ensure_outward(cloth)
    parts.append(cloth)
    return assemble('flag', parts, COL, origin='axis')


def lamp():
    parts = []
    post = fillet([(0.0, 0.0), (0.095, 0.0), (0.095, 0.03), (0.06, 0.05), (0.05, 0.09),
                   (0.03, 0.115), (0.024, 0.14), (0.022, 0.6), (0.04, 0.615), (0.042, 0.64),
                   (0.0, 0.64)], [0, 0.012, 0.012, 0.015, 0.012, 0.01, 0.0, 0.01, 0.006, 0],
                  max_seg_deg=20)
    parts.append(lathe('lamp_post', post, ['Ink'], segs=20, sharp_angle=50))
    parts.append(uv_sphere('lamp_bulb', ['Emissive'], center=(0, 0, 0.715), radii=(0.088,) * 3,
                           segs=24, rings=14))
    cap = fillet([(0.0, 0.79), (0.034, 0.79), (0.02, 0.815), (0.0, 0.822)],
                 [0, 0.008, 0.008, 0], max_seg_deg=20)
    parts.append(lathe('lamp_cap', cap, ['Ink'], segs=16, sharp_angle=50))
    return assemble('lamp', parts, COL, origin='axis')


BUILDERS = [
    ('tree_round', tree_round),
    ('tree_pine', tree_pine),
    ('bush', bush),
    ('rock', rock),
    ('cloud', cloud),
    ('flag', flag),
    ('lamp', lamp),
]
