"""tokens.glb, stage 3: ten more player tokens (four free starters, six premium).

Same conventions as rl_tokens.py and rl_tokens2.py: Blender Z up, front = -Y,
vertical axis on x=0,y=0, resting on z=0, inside the 0.8 x 1.0 x 0.8 envelope,
PlayerColor on a large visible area.  build_assets.py appends these nodes to
tokens.glb after stage 2 (rl_export.append_glb), so the first twenty nodes stay
byte-for-byte unchanged.  Helpers of the earlier stages are only called, never
modified.  The few new materials are registered into rl_common.MATERIALS from
this module (same <token>_<Name> naming), so rl_common itself stays untouched.
"""
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

import rl_common
from rl_common import (DEG, TAU, add_weighted_normals, apply_modifiers, arc, box, capsule,
                       catmull_rom, collection, ensure_outward, extrude_outline, fillet, lathe,
                       mesh_object, remove_object, rot_to, rounded_box, sd_box, sd_capsule,
                       sd_ellipsoid, sd_round_cone, sd_sphere, sd_torus, sdf_mesh, sdf_normal,
                       sdf_raycast, smax, smin, torus, transform, tube, uv_sphere)
from rl_tokens import finish, lathe_point, stick_on, surface_frame
from rl_tokens2 import place, rope_ring, sd_ellipsoid_rot, surface_path

# --------------------------------------------------------------------------
# stage-3 materials (registered here; shared ones come from rl_common)
# --------------------------------------------------------------------------

STAGE3_MATERIALS = {
    'frog_Belly': dict(color='#FFF1C2', roughness=0.45),
    'frog_Blush': dict(color='#FF8FAE', roughness=0.5),
    'skyscraper_Window': dict(color='#FFF0C8', roughness=0.18, emission='#FFE2A0', strength=0.9),
    'whale_Water': dict(color='#59CDF2', roughness=0.12, coat=0.6, coat_roughness=0.05),
    'whale_Spout': dict(color='#C8F3FF', roughness=0.15, coat=0.5, coat_roughness=0.05),
    'whale_Belly': dict(color='#FFF2DC', roughness=0.45),
    'whale_Blush': dict(color='#FF8FAE', roughness=0.5),
    'dragon_Belly': dict(color='#FFE3A1', roughness=0.45),
    'dragon_Horn': dict(color='#FFF3DA', roughness=0.4),
    'dragon_Blush': dict(color='#FF8FAE', roughness=0.5),
}
for _name, _spec in STAGE3_MATERIALS.items():
    if rl_common.MATERIALS.setdefault(_name, _spec) != _spec:
        raise ValueError('material %r is already defined differently' % _name)


# --------------------------------------------------------------------------
# helpers (new)
# --------------------------------------------------------------------------


def _rcyl(rho, z, r, z0, z1, rad):
    """Rounded vertical cylinder SDF from (rho, z): radius r, z0..z1, edge radius rad."""
    qx = rho - (r - rad)
    qz = np.abs(z - 0.5 * (z0 + z1)) - (0.5 * (z1 - z0) - rad)
    return (np.sqrt(np.maximum(qx, 0.0) ** 2 + np.maximum(qz, 0.0) ** 2)
            + np.minimum(np.maximum(qx, qz), 0.0) - rad)


def _box2(x, z, hx, hz):
    """2D box SDF (centred on the origin, half sizes hx, hz)."""
    qx, qz = np.abs(x) - hx, np.abs(z) - hz
    return (np.sqrt(np.maximum(qx, 0.0) ** 2 + np.maximum(qz, 0.0) ** 2)
            + np.minimum(np.maximum(qx, qz), 0.0))


def _extrude(d2, y, hy, rr):
    """Extrude a 2D SDF (x-z plane) to half thickness hy along Y, rims rounded by rr."""
    wx = d2 + rr
    wy = np.abs(y) - hy + rr
    return (np.minimum(np.maximum(wx, wy), 0.0)
            + np.sqrt(np.maximum(wx, 0.0) ** 2 + np.maximum(wy, 0.0) ** 2) - rr)


def repair_pinches(obj):
    """Keep an SDF mesh closed and manifold.  Surface nets can pinch two sheets
    together on one edge (4 faces) where two surfaces nearly touch, and heavy
    decimation of thin slabs can leave a pin hole: cut the pinches out and cap
    every hole (SDF meshes are closed by construction)."""
    me = obj.data
    for it in range(5):
        bm = bmesh.new()
        bm.from_mesh(me)
        bad = [e for e in bm.edges if len(e.link_faces) > 2]
        rim = [e for e in bm.edges if len(e.link_faces) == 1]
        if not bad and not rim:
            bm.free()
            break
        verts = {v for e in bad for v in e.verts}
        if it > 0:                      # a hole survived the fill: widen it by one ring first
            verts |= {v for e in rim for v in e.verts}
        faces = {f for v in verts for f in v.link_faces}
        if faces:
            bmesh.ops.delete(bm, geom=list(faces), context='FACES')
        loose_e = [e for e in bm.edges if not e.link_faces]
        bmesh.ops.delete(bm, geom=loose_e, context='EDGES')
        loose_v = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose_v, context='VERTS')
        new = bmesh.ops.holes_fill(bm, edges=bm.edges[:], sides=0)['faces']
        new = bmesh.ops.triangulate(bm, faces=new, quad_method='FIXED',
                                    ngon_method='EAR_CLIP')['faces']
        for f in new:
            f.smooth = True
        bm.to_mesh(me)
        bm.free()
    me.update()
    return obj


def sdf_part(name, sdf, bmin, bmax, h, mats, target_tris=None):
    return repair_pinches(sdf_mesh(name, sdf, bmin, bmax, h, mats, target_tris=target_tris))


def skin_patch(name, sdf, mats, cx, cz, ax, az, lift=0.009, depth=0.032, h=0.0055,
               target_tris=400, y_max=0.0, soft=0.006):
    """Thin slab hugging the front (-Y side) of `sdf` inside the ellipse (ax, az)
    around (cx, cz): a belly / chin patch that follows the body exactly."""
    def f(P):
        e = (np.sqrt(((P[:, 0] - cx) / ax) ** 2 + ((P[:, 2] - cz) / az) ** 2) - 1.0) * min(ax, az)
        s = sdf(P)
        shell = np.maximum(s - lift, -(s + depth))
        return smax(np.maximum(shell, P[:, 1] - y_max), e, soft)

    hit = sdf_raycast(sdf, (cx, -1.5, cz), (0, 1, 0))
    return sdf_part(name, f, (cx - ax - 0.02, hit.y - lift - 0.03, cz - az - 0.02),
                    (cx + ax + 0.02, y_max + 0.01, cz + az + 0.02), h, mats,
                    target_tris=target_tris)


def nut(name, mats, r, h, z0=0.0, segs=6, chamfer=0.3):
    """Hex (or pentagon, segs=5) nut with a chamfered top, standing on z0."""
    prof = [(0.0, z0), (r, z0), (r, z0 + h * (1.0 - chamfer)), (r * 0.78, z0 + h), (0.0, z0 + h)]
    return lathe(name, prof, list(mats), segs=segs, sharp_angle=30, phase=math.pi / segs)


def coin_lo(name, radius, half, mats=('Gold',), segs=10):
    """Light coin with rounded rims (axis +Z, centred on the origin)."""
    e = min(0.005, half * 0.45)
    prof = [(0.0, -half), (radius - e, -half), (radius, -half + e), (radius, half - e),
            (radius - e, half), (0.0, half)]
    return lathe(name, prof, list(mats), segs=segs, sharp_angle=40)


def frame_from(x_axis, z_hint):
    """Right-handed 3x3 rotation with local X along x_axis and local Z near z_hint."""
    u = Vector(x_axis).normalized()
    w = Vector(z_hint)
    w = (w - u * w.dot(u)).normalized()
    v = w.cross(u)
    return Matrix((u, v, w)).transposed()


def ring_tube(name, mats, pts, radius, segs=6):
    """Closed tube along a loop around the Z axis (frames from the radial direction,
    so the loop closes without a twist)."""
    P = [Vector(p) for p in pts]
    n = len(P)
    verts, faces = [], []
    for i in range(n):
        T = (P[(i + 1) % n] - P[i - 1]).normalized()
        rad = Vector((P[i].x, P[i].y, 0.0))
        N = (rad - T * rad.dot(T)).normalized()
        B = T.cross(N)
        for s in range(segs):
            a = TAU * s / segs
            verts.append(tuple(P[i] + (N * math.cos(a) + B * math.sin(a)) * radius))
    for i in range(n):
        for s in range(segs):
            a0, a1 = i * segs + s, i * segs + (s + 1) % segs
            b0, b1 = ((i + 1) % n) * segs + s, ((i + 1) % n) * segs + (s + 1) % segs
            faces.append((a0, a1, b1, b0))
    return ensure_outward(mesh_object(name, verts, faces, list(mats), smooth=True))


def ribbon_loop(name, mats, a, b, width, thick, segs=24, csegs=8):
    """Closed ribbon band round the origin: an ellipse (a, b) in the X-Z plane,
    band width along Y, rounded-rectangle section."""
    verts, faces = [], []
    for i in range(segs):
        t = TAU * i / segs
        px, pz = a * math.cos(t), b * math.sin(t)
        nx, nz = b * math.cos(t), a * math.sin(t)          # outward normal of the ellipse
        ln = math.hypot(nx, nz)
        nx, nz = nx / ln, nz / ln
        for j in range(csegs):
            ph = TAU * j / csegs
            c, s = math.cos(ph), math.sin(ph)
            sc = (abs(c) ** 3 + abs(s) ** 3) ** (-1.0 / 3.0)
            dn, dy = 0.5 * thick * c * sc, 0.5 * width * s * sc
            verts.append((px + nx * dn, dy, pz + nz * dn))
    for i in range(segs):
        for j in range(csegs):
            a0 = i * csegs + j
            b0 = ((i + 1) % segs) * csegs + j
            c0 = ((i + 1) % segs) * csegs + (j + 1) % csegs
            d0 = i * csegs + (j + 1) % csegs
            faces.append((a0, b0, c0, d0))
    return ensure_outward(mesh_object(name, verts, faces, list(mats), smooth=True))


# --------------------------------------------------------------------------
# token_die  ("Lucky Roll")
# --------------------------------------------------------------------------

DIE_S, DIE_R = 0.54, 0.085            # edge length, edge rounding
DIE_PIP_R, DIE_PIP_D, DIE_G = 0.045, 0.021, 0.122
DIE_Z = 0.083                         # bottom of the cube (just sunk into the base)
DIE_TURN = -30.0                      # about Z: from the game camera the top + two sides show
# local face normal -> value; top 5, front-left 3, front-right 6 (1-2-3 counter-clockwise)
DIE_FACES = [((0, 0, 1), 5), ((0, -1, 0), 3), ((1, 0, 0), 6), ((0, 1, 0), 4), ((-1, 0, 0), 1)]
_G = DIE_G
DIE_LAYOUTS = {
    1: [(0, 0)],
    3: [(-_G, -_G), (0, 0), (_G, _G)],
    4: [(-_G, -_G), (_G, -_G), (-_G, _G), (_G, _G)],
    5: [(-_G, -_G), (_G, -_G), (0, 0), (-_G, _G), (_G, _G)],
    6: [(-_G, -_G), (-_G, 0), (-_G, _G), (_G, -_G), (_G, 0), (_G, _G)],
}


def _face_tangents(n):
    n = Vector(n)
    up = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((0, 1, 0))
    t1 = up.cross(n).normalized()
    t2 = n.cross(t1).normalized()
    return t1, t2


def token_die():
    # cube with concave pips (same recipe as the board die in rl_dice.py)
    body = rounded_box('tdie_body', (DIE_S,) * 3, DIE_R, ['PlayerColor', 'Ink'], m=4)
    rs = (DIE_PIP_R ** 2 + DIE_PIP_D ** 2) / (2 * DIE_PIP_D)      # cutter sphere radius
    cutters = collection('_tdie_cutters')
    cut_objs = []
    for normal, value in DIE_FACES:
        n = Vector(normal)
        t1, t2 = _face_tangents(n)
        for (u, v) in DIE_LAYOUTS[value]:
            c = n * (DIE_S / 2 + rs - DIE_PIP_D) + t1 * u + t2 * v
            s = uv_sphere('tdie_pip', ['Ink'], center=c, radii=(rs, rs, rs), segs=20, rings=14,
                          rot=rot_to(n))
            for col in list(s.users_collection):
                col.objects.unlink(s)
            cutters.objects.link(s)
            s.hide_render = True
            cut_objs.append(s)
    mod = body.modifiers.new('Pips', 'BOOLEAN')
    mod.operation = 'DIFFERENCE'
    mod.operand_type = 'COLLECTION'
    mod.collection = cutters
    mod.solver = 'EXACT'
    mod.material_mode = 'TRANSFER'
    apply_modifiers(body)
    for s in cut_objs:
        remove_object(s)
    bpy.data.collections.remove(cutters)
    me = body.data
    if me.has_custom_normals and 'custom_normal' in me.attributes:
        me.attributes.remove(me.attributes['custom_normal'])
    me.shade_smooth()
    me.set_sharp_from_angle(angle=35 * DEG)
    add_weighted_normals(body)
    apply_modifiers(body)
    transform(body, Matrix.Translation((0.0, 0.0, DIE_Z + DIE_S / 2)) @
              Matrix.Rotation(DIE_TURN * DEG, 4, 'Z'))
    base = fillet([(0.0, 0.0), (0.33, 0.0), (0.35, 0.04), (0.322, 0.085), (0.0, 0.085)],
                  [0, 0.018, 0.022, 0.014, 0], max_seg_deg=20)
    parts = [body, lathe('tdie_base', base, ['Gold'], segs=48, sharp_angle=50)]
    return finish('token_die', parts)


# --------------------------------------------------------------------------
# token_cone  ("Road Work")
# --------------------------------------------------------------------------

CONE_RB, CONE_RT, CONE_ZB, CONE_ZT = 0.228, 0.06, 0.125, 0.915
CONE_BANDS = [(0.33, 0.47), (0.585, 0.672)]
CONE_UP = 0.0075


def _cone_r(z):
    return CONE_RB + (CONE_RT - CONE_RB) * (z - CONE_ZB) / (CONE_ZT - CONE_ZB)


def _squircle(n):
    def f(r, z, th):
        c, s = abs(math.cos(th)), abs(math.sin(th))
        return r / (c ** n + s ** n) ** (1.0 / n)
    return f


def token_cone():
    parts = []
    foot = fillet([(0.0, 0.0), (0.285, 0.0), (0.285, 0.07), (0.0, 0.07)], [0, 0.018, 0.026, 0],
                  max_seg_deg=15)
    parts.append(lathe('tcone_foot', foot, ['PlayerColor'], segs=64, radial_fn=_squircle(5.0),
                       sharp_angle=None))
    prof = [(0.0, 0.06), (0.262, 0.06)]
    prof += catmull_rom([(0.262, 0.06), (0.256, 0.083), (0.24, 0.105), (CONE_RB, CONE_ZB)],
                        samples=3)[1:]
    e = 0.004
    for (z0, z1) in CONE_BANDS:
        prof += [(_cone_r(z0 - e), z0 - e), (_cone_r(z0) + CONE_UP, z0),
                 (_cone_r(z1) + CONE_UP, z1), (_cone_r(z1 + e), z1 + e)]
    prof.append((_cone_r(CONE_ZT), CONE_ZT))
    prof += [(CONE_RT * math.cos(p * DEG), CONE_ZT + 0.6 * CONE_RT * math.sin(p * DEG))
             for p in np.linspace(0, 90, 7)[1:]]
    prof[-1] = (0.0, prof[-1][1])
    seg_mats = []
    for (ra, za), (rb, zb) in zip(prof[:-1], prof[1:]):
        zm = (za + zb) / 2
        seg_mats.append(1 if any(z0 - e <= zm <= z1 + e for (z0, z1) in CONE_BANDS) else 0)
    parts.append(lathe('tcone_body', prof, ['PlayerColor', 'White'], segs=48, seg_mats=seg_mats,
                       sharp_angle=40))
    return finish('token_cone', parts)


# --------------------------------------------------------------------------
# token_hydrant  ("Hydro")
# --------------------------------------------------------------------------


def _outlet(name, axis, z, r, x0, x1, cap_r, cap_len):
    """Hose outlet: neck along `axis` from x0 (inside the barrel) to x1, hex cap + nut."""
    out = []
    neck = fillet([(0.0, x0), (r, x0), (r, x1 - 0.024), (r + 0.014, x1 - 0.015),
                   (r + 0.014, x1), (0.0, x1)], [0, 0.0, 0.006, 0.004, 0.004, 0], max_seg_deg=25)
    out.append(lathe(name + '_neck', neck, ['PlayerColor'], segs=20, sharp_angle=50))
    out.append(nut(name + '_cap', ['Chrome'], cap_r, cap_len, z0=x1 - 0.004, segs=6, chamfer=0.25))
    out.append(nut(name + '_nut', ['Chrome'], cap_r * 0.42, 0.026, z0=x1 + cap_len - 0.006, segs=5,
                   chamfer=0.35))
    M = Matrix.Translation((0.0, 0.0, z)) @ rot_to(axis).to_4x4()
    return [place(o, M) for o in out]


def token_hydrant():
    parts = []
    body = fillet([(0.0, 0.0), (0.262, 0.0), (0.262, 0.052), (0.215, 0.066), (0.198, 0.1),
                   (0.19, 0.3), (0.186, 0.488), (0.226, 0.5), (0.226, 0.552), (0.2, 0.568)],
                  [0, 0.016, 0.014, 0.012, 0.03, 0, 0.01, 0.012, 0.012, 0], max_seg_deg=22)
    dome = catmull_rom([(0.2, 0.568), (0.194, 0.612), (0.172, 0.668), (0.128, 0.716),
                        (0.067, 0.745), (0.0, 0.754)], samples=3)
    parts.append(lathe('hyd_body', body + dome[1:], ['PlayerColor'], segs=44, sharp_angle=50))
    # operating nut on the bonnet
    parts.append(nut('hyd_top', ['Chrome'], 0.06, 0.075, z0=0.735, segs=5, chamfer=0.22))
    # bolts on the foot flange and the bonnet flange
    for k in range(8):
        a = (k * 45 + 22.5) * DEG
        for (rr, zz, rb) in ((0.238, 0.056, 0.017), (0.213, 0.557, 0.015)):
            b = nut('hyd_bolt', ['Chrome'], rb, 0.017, segs=6, chamfer=0.35)
            place(b, Matrix.Translation((rr * math.cos(a), rr * math.sin(a), zz)) @
                  Matrix.Rotation(a, 4, 'Z'))
            parts.append(b)
    # two side outlets and the big front pumper outlet
    for sx in (-1, 1):
        parts += _outlet('hyd_side', (sx, 0, 0), 0.39, 0.066, 0.1, 0.27, 0.078, 0.038)
    parts += _outlet('hyd_front', (0, -1, 0), 0.355, 0.082, 0.1, 0.262, 0.096, 0.042)
    return finish('token_hydrant', parts)


# --------------------------------------------------------------------------
# token_rook  ("Castle Keep")
# --------------------------------------------------------------------------

ROOK_MERLONS = 6


def _rook_sdf(P):
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    rho = np.sqrt(x * x + y * y)
    d = _rcyl(rho, z, 0.305, -0.1, 0.1, 0.03)                                   # base disc
    d = smin(d, sd_round_cone(P, (0, 0, 0.16), (0, 0, 0.6), 0.228, 0.178), 0.05)  # tapered body
    d = smin(d, _rcyl(rho, z, 0.25, 0.68, 0.955, 0.032), 0.1)                    # turret + corbel
    d = smax(d, -_rcyl(rho, z, 0.168, 0.86, 1.3, 0.02), 0.025)                   # hollow top
    sector = TAU / ROOK_MERLONS
    c0 = -math.pi / 2 + sector / 2                                  # a merlon faces the front
    a = (np.arctan2(y, x) - c0 + sector / 2) % sector - sector / 2
    q = np.stack([rho * np.cos(a), rho * np.sin(a), z], 1)
    d = smax(d, -sd_box(q, (0.35, 0.0, 1.04), (0.22, 0.047, 0.18)), 0.02)       # crenels
    return smax(d, -z, 0.004)


def token_rook():
    sdf = _rook_sdf
    parts = [sdf_part('rook_body', sdf, (-0.33, -0.33, -0.01), (0.33, 0.33, 0.97), 0.0085,
                      ['PlayerColor'], target_tris=5000)]
    # contrasting gold ring where the tower meets the base
    parts.append(torus('rook_ring', ['Gold'], 0.246, 0.028, segs=48, csegs=10,
                       center=(0, 0, 0.126)))
    # arched door + arrow slits
    w, h, z0 = 0.1, 0.15, 0.165
    rr = w / 2
    outline = [(-rr, z0), (rr, z0), (rr, z0 + h - rr)] + arc((0.0, z0 + h - rr), rr, 0, 180, 8)[1:]
    door = extrude_outline('rook_door', outline, 0.04, ['Ink'], bevel=0.006, segments=2)
    yd = sdf_raycast(sdf, (0, -1, z0 + 0.05), (0, 1, 0)).y
    place(door, Matrix.Translation((0.0, yd + 0.011, 0.0)))
    parts.append(door)
    for ang in (-48, 48):
        a = (ang - 90) * DEG
        hit = sdf_raycast(sdf, (math.cos(a), math.sin(a), 0.47), (-math.cos(a), -math.sin(a), 0))
        n = sdf_normal(sdf, hit)
        parts.append(uv_sphere('rook_slit', ['Ink'], center=hit + n * 0.002,
                               radii=(0.017, 0.012, 0.05), segs=14, rings=8, rot=surface_frame(n)))
    return finish('token_rook', parts)


# --------------------------------------------------------------------------
# token_frog  ("Lily")
# --------------------------------------------------------------------------

_FOOT_R = {sx: np.array(Matrix.Rotation(sx * 28 * DEG, 3, 'Z')) for sx in (-1, 1)}


def _frog_core(P):
    return smin(sd_ellipsoid(P, (0.0, 0.03, 0.25), (0.245, 0.22, 0.25)),
                sd_ellipsoid(P, (0.0, -0.015, 0.5), (0.258, 0.215, 0.18)), 0.12)


def _frog_sdf(P):
    d = _frog_core(P)
    for sx in (-1, 1):
        # eye bumps, thighs, hind feet, arms, hands
        d = smin(d, sd_sphere(P, (sx * 0.122, -0.035, 0.632), 0.094), 0.06)
        d = smin(d, sd_ellipsoid(P, (sx * 0.2, 0.06, 0.12), (0.11, 0.152, 0.112)), 0.05)
        d = smin(d, sd_ellipsoid_rot(P, (sx * 0.248, -0.085, 0.026), (0.074, 0.112, 0.028),
                                     _FOOT_R[sx]), 0.03)
        d = smin(d, sd_round_cone(P, (sx * 0.13, -0.11, 0.3), (sx * 0.098, -0.178, 0.07), 0.05,
                                  0.04), 0.04)
        d = smin(d, sd_ellipsoid(P, (sx * 0.092, -0.205, 0.026), (0.054, 0.06, 0.028)), 0.03)
    return smax(d, -P[:, 2], 0.008)


def token_frog():
    sdf = _frog_sdf
    parts = [sdf_part('frog_body', sdf, (-0.37, -0.33, -0.01), (0.37, 0.3, 0.75), 0.008,
                      ['PlayerColor'], target_tris=4300)]
    parts.append(skin_patch('frog_belly', _frog_core, ['frog_Belly'], 0.0, 0.25, 0.135, 0.145,
                            target_tris=360))
    # toes: three round pads on each hand and foot
    for sx in (-1, 1):
        for k in (-1, 0, 1):
            a = (-90 + sx * 28 + k * 32) * DEG
            c = Vector((sx * 0.248, -0.085, 0.02)) + Vector((math.cos(a), math.sin(a), 0)) * 0.11
            parts.append(uv_sphere('frog_toe', ['PlayerColor'], center=c,
                                   radii=(0.026, 0.026, 0.02), segs=10, rings=6))
            a2 = (-90 + k * 34) * DEG
            c2 = Vector((sx * 0.092, -0.205, 0.018)) + \
                Vector((math.cos(a2), math.sin(a2), 0)) * 0.058
            parts.append(uv_sphere('frog_finger', ['PlayerColor'], center=c2,
                                   radii=(0.021, 0.021, 0.017), segs=10, rings=5))
    # big eyes: white eyeball, black pupil, glint
    for sx in (-1, 1):
        ec = Vector((sx * 0.121, -0.08, 0.66))
        parts.append(uv_sphere('frog_eyeball', ['White'], center=ec, radii=(0.075,) * 3, segs=18,
                               rings=10))
        n = Vector((sx * 0.1, -1.0, 0.36)).normalized()
        parts.append(uv_sphere('frog_pupil', ['Ink'], center=ec + n * 0.064,
                               radii=(0.04, 0.019, 0.046), segs=16, rings=8, rot=surface_frame(n)))
        g = Vector((sx * 0.1 - 0.28, -1.0, 0.62)).normalized()
        parts.append(uv_sphere('frog_glint', ['White'], center=ec + g * 0.082,
                               radii=(0.014, 0.008, 0.016), segs=10, rings=6, rot=surface_frame(g)))
    smile = [(x, 0.452 - 0.03 * math.cos(math.pi * x / 0.3)) for x in np.linspace(-0.14, 0.14, 11)]
    parts.append(tube('frog_smile', ['Ink'], surface_path(sdf, smile, 0.002), 0.0078, segs=8))
    for sx in (-1, 1):
        parts.append(stick_on(sdf, sx * 0.178, 0.485, (0.046, 0.02, 0.027), ['frog_Blush'],
                              'frog_blush', lift=-0.012, segs=14, rings=6))
        parts.append(stick_on(sdf, sx * 0.034, 0.535, (0.011, 0.008, 0.009), ['Ink'],
                              'frog_nostril', lift=-0.002, segs=10, rings=6))
    return finish('token_frog', parts)


# --------------------------------------------------------------------------
# token_bulb  ("Bright Idea")
# --------------------------------------------------------------------------

BULB_OUT = catmull_rom([(0.11, 0.405), (0.113, 0.445), (0.135, 0.5), (0.182, 0.56),
                        (0.232, 0.63), (0.258, 0.7), (0.262, 0.77), (0.242, 0.842),
                        (0.196, 0.905), (0.126, 0.948), (0.06, 0.966), (0.0, 0.97)], samples=3)


def token_bulb():
    parts = []
    # player-coloured lamp socket with a foot plate and a gold lip
    socket = fillet([(0.0, 0.0), (0.285, 0.0), (0.298, 0.03), (0.275, 0.064), (0.192, 0.08),
                     (0.182, 0.105), (0.182, 0.25), (0.166, 0.262), (0.0, 0.262)],
                    [0, 0.018, 0.018, 0.02, 0.022, 0.0, 0.012, 0.0, 0], max_seg_deg=30)
    parts.append(lathe('bulb_socket', socket, ['PlayerColor'], segs=40, sharp_angle=50))
    parts.append(torus('bulb_lip', ['Gold'], 0.178, 0.014, segs=40, csegs=6,
                       center=(0, 0, 0.253)))
    # brass screw base with a real helical thread

    def thread(r, z, th):
        if r < 0.05:
            return r
        w = min(1.0, max(0.0, (z - 0.258) / 0.012), max(0.0, (0.362 - z) / 0.012))
        return r + 0.0095 * w * math.cos(TAU * (z - 0.258) / 0.032 - th)

    screw = [(0.0, 0.24), (0.113, 0.24)] + [(0.113, z) for z in np.linspace(0.252, 0.372, 22)] + \
        [(0.1, 0.38), (0.0, 0.38)]
    parts.append(lathe('bulb_screw', screw, ['Gold'], segs=28, radial_fn=thread, sharp_angle=None))
    # player-coloured collar where the glass meets the base
    collar = fillet([(0.0, 0.358), (0.134, 0.358), (0.142, 0.385), (0.124, 0.414), (0.0, 0.414)],
                    [0, 0.008, 0.013, 0.008, 0], max_seg_deg=30)
    parts.append(lathe('bulb_collar', collar, ['PlayerColor'], segs=32, sharp_angle=50))
    # pear-shaped glass globe (solid, like the other glass parts in the set)
    parts.append(lathe('bulb_glass', [(0.0, 0.405)] + BULB_OUT, ['Glass'], segs=36,
                       sharp_angle=None))
    # filament: a glowing five-loop crown on a chrome post with spokes and lead-ins
    zm, amp, rf = 0.68, 0.05, 0.082
    crown = [(rf * math.cos(t), rf * math.sin(t), zm + amp * math.cos(5 * t))
             for t in np.linspace(0, TAU, 65, endpoint=False)]
    parts.append(ring_tube('bulb_filament', ['Emissive'], crown, 0.009, segs=6))
    parts.append(capsule('bulb_post', ['Chrome'], (0, 0, 0.41), (0, 0, 0.745), 0.011, segs=8,
                         rings=2))
    for k in range(5):
        t = TAU * k / 5
        tip = (rf * math.cos(t), rf * math.sin(t), zm + amp)
        parts.append(tube('bulb_spoke', ['Chrome'], [(0.0, 0.0, 0.74), tip], 0.0045, segs=5))
    for k in (0, 2):
        t2 = TAU * k / 5 + TAU / 10 + math.pi / 2
        low = (rf * math.cos(t2), rf * math.sin(t2), zm - amp)
        foot = (0.03 * math.cos(t2), 0.03 * math.sin(t2), 0.42)
        parts.append(tube('bulb_lead', ['Chrome'], [foot, low], 0.0045, segs=5))
    return finish('token_bulb', parts)


# --------------------------------------------------------------------------
# token_skyscraper  ("Deco Tower")
# --------------------------------------------------------------------------

# (half width, z bottom, z top, window columns, floors)
SKY_TIERS = [(0.17, 0.09, 0.56, 3, 8), (0.128, 0.56, 0.72, 2, 3), (0.088, 0.72, 0.82, 1, 2)]


def _windows(hw, z0, z1, cols, floors, out):
    ww = 0.042 if cols > 1 else 0.05
    margin = 0.052
    edge = hw - margin - ww / 2
    xs = [0.0] if cols == 1 else list(np.linspace(-edge, edge, cols))
    pitch = (z1 - z0 - 0.05) / floors
    wh = pitch * 0.68
    zs = [z0 + 0.025 + pitch * (k + 0.5) for k in range(floors)]
    for (nx, ny) in ((0, -1), (1, 0), (0, 1), (-1, 0)):
        for x in xs:
            for z in zs:
                if ny:
                    c, size = (x, ny * (hw - 0.003), z), (ww, 0.012, wh)
                else:
                    c, size = (nx * (hw - 0.003), x, z), (0.012, ww, wh)
                out.append(box('sky_window', size, ['skyscraper_Window'], center=c))


def token_skyscraper():
    parts = []
    parts.append(rounded_box('sky_podium', (0.46, 0.46, 0.09), 0.03, ['PlayerColor'], m=3,
                             center=(0.0, 0.0, 0.045)))
    parts.append(rounded_box('sky_podium_trim', (0.474, 0.474, 0.018), 0.008, ['Gold'], m=1,
                             center=(0.0, 0.0, 0.066)))
    # each setback: player-coloured roof ledge, thin gold band just under its edge
    for (hw, z0, z1, cols, floors) in SKY_TIERS:
        parts.append(rounded_box('sky_tier', (2 * hw, 2 * hw, z1 - z0 + 0.012), 0.028,
                                 ['PlayerColor'], m=3, center=(0.0, 0.0, (z0 + z1) / 2 + 0.006)))
        parts.append(rounded_box('sky_band', (2 * hw + 0.016, 2 * hw + 0.016, 0.018), 0.008,
                                 ['Gold'], m=1, center=(0.0, 0.0, z1 - 0.013)))
        _windows(hw, z0, z1, cols, floors, parts)
    # stepped gold crown, chrome spire, glowing beacon
    for (hw, z0, z1) in ((0.064, 0.82, 0.86), (0.046, 0.86, 0.893), (0.03, 0.893, 0.922)):
        parts.append(rounded_box('sky_crown', (2 * hw, 2 * hw, z1 - z0 + 0.01), 0.01, ['Gold'],
                                 m=2, center=(0.0, 0.0, (z0 + z1) / 2)))
    parts.append(capsule('sky_spire', ['Chrome'], (0, 0, 0.915), (0, 0, 0.975), 0.012, segs=12,
                         rings=2, radius_b=0.005))
    parts.append(uv_sphere('sky_beacon', ['Emissive'], center=(0, 0, 0.982), radii=(0.018,) * 3,
                           segs=14, rings=8))
    return finish('token_skyscraper', parts)


# --------------------------------------------------------------------------
# token_key  ("Key to the City")
# --------------------------------------------------------------------------

KEY_BOW_Z = 0.241            # centre of the trefoil bow
KEY_TURN = 30.0              # the key plane is turned so it never shows edge-on
KEY_RIBBON_Z = 0.53


def _key_sdf(P):
    """Key in its own frame: x right, z up, the flat faces look along -Y / +Y."""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    px, pz = x, z - KEY_BOW_Z
    d2 = np.sqrt(px * px + pz * pz) - 0.055                          # hub (gem seat)
    for (ax, az) in ((-1, 0), (1, 0), (0, -1)):                      # trefoil: three ring lobes
        rl = np.sqrt((px - ax * 0.088) ** 2 + (pz - az * 0.088) ** 2)
        d2 = smin(d2, np.abs(rl - 0.058) - 0.025, 0.014)
    d = _extrude(d2, y, 0.045, 0.017)
    d = smin(d, sd_capsule(P, (0, 0, KEY_BOW_Z + 0.04), (0, 0, 0.92), 0.046), 0.02)   # shaft
    for zb in (KEY_BOW_Z + 0.1, KEY_BOW_Z + 0.137):
        d = smin(d, sd_torus(P, (0, 0, zb), 0.047, 0.02), 0.01)                      # beads
    d = smin(d, sd_sphere(P, (0, 0, KEY_BOW_Z + 0.19), 0.06), 0.02)                   # knop
    d = smin(d, sd_sphere(P, (0, 0, 0.936), 0.055), 0.02)                             # tip
    bit = _box2(x - 0.085, z - 0.826, 0.08, 0.075)                                    # bit + teeth
    bit = smax(bit, -_box2(x - 0.15, z - 0.79, 0.05, 0.016), 0.008)
    bit = smax(bit, -_box2(x - 0.165, z - 0.856, 0.045, 0.018), 0.008)
    d = smin(d, _extrude(bit, y, 0.032, 0.012), 0.018)
    return d


def token_key():
    parts = []
    # velvet cushion in the player's colour with a gold cord
    cushion = fillet([(0.0, 0.0), (0.26, 0.0), (0.279, 0.034), (0.263, 0.064), (0.18, 0.084),
                      (0.0, 0.092)], [0, 0.016, 0.02, 0.022, 0.03, 0], max_seg_deg=20)
    parts.append(lathe('key_cushion', cushion, ['PlayerColor'], segs=48, sharp_angle=None))
    parts.append(rope_ring('key_cord', ['Gold'], 0.276, 0.013, 0.034, segs=48, csegs=7, twist=10))
    key = []
    key.append(sdf_part('key_body', _key_sdf, (-0.2, -0.065, 0.05), (0.2, 0.065, 1.0), 0.0055,
                        ['Gold'], target_tris=3400))
    for sy in (-1, 1):                                                 # gem on both faces
        key.append(uv_sphere('key_gem', ['PlayerColor'], center=(0.0, sy * 0.04, KEY_BOW_Z),
                             radii=(0.046, 0.025, 0.046), segs=18, rings=9))
    # ribbon bow tied round the shaft
    zr = KEY_RIBBON_Z
    key.append(uv_sphere('key_knot', ['PlayerColor'], center=(0.0, 0.0, zr),
                         radii=(0.062, 0.058, 0.052), segs=18, rings=9))
    for sx in (-1, 1):
        # bow-tie loop: lies flat, ribbon face to the front
        loop = ribbon_loop('key_loop', ['PlayerColor'], 0.088, 0.036, 0.074, 0.016)
        place(loop, Matrix.Translation((sx * 0.094, 0.0, zr + 0.02)) @
              Matrix.Rotation(-sx * 20 * DEG, 4, 'Y') @ Matrix.Rotation(90 * DEG, 4, 'X'))
        key.append(loop)
        tail = [(-0.03, 0.0), (-0.03, -0.135), (0.0, -0.112), (0.03, -0.135), (0.03, 0.0)]
        t = extrude_outline('key_tail', tail[::-1], 0.016, ['PlayerColor'], bevel=0.006, segments=2)
        place(t, Matrix.Translation((sx * 0.026, -0.046, zr - 0.015)) @
              Matrix.Rotation(sx * 24 * DEG, 4, 'Y'))
        key.append(t)
    R = Matrix.Rotation(KEY_TURN * DEG, 4, 'Z')
    parts += [place(o, R) for o in key]
    return finish('token_key', parts)


# --------------------------------------------------------------------------
# token_whale  ("Big Splash")
# --------------------------------------------------------------------------

# spine (y, z, radius) from the head to the tail stock
_WHALE = [(-0.1, 0.285, 0.212), (0.05, 0.215, 0.17), (0.16, 0.24, 0.12), (0.226, 0.305, 0.082),
          (0.258, 0.39, 0.057), (0.266, 0.47, 0.041)]
_FLUKE_R = {sx: np.array(Matrix.Rotation(-sx * 24 * DEG, 3, 'Y')) for sx in (-1, 1)}
_FLIP_R = {sx: np.array(Matrix.Rotation(sx * 20 * DEG, 3, 'Z') @
                        Matrix.Rotation(sx * 32 * DEG, 3, 'Y')) for sx in (-1, 1)}
WATER_Z = 0.09
WHALE_TURN = -30.0           # head turned to the front-left: the arched profile reads in game


def _whale_core(P):
    d = np.full(len(P), 10.0)
    for (y0, z0, r0), (y1, z1, r1) in zip(_WHALE[:-1], _WHALE[1:]):
        d = smin(d, sd_round_cone(P, (0, y0, z0), (0, y1, z1), r0, r1), 0.02)
    return d


def _whale_sdf(P):
    d = _whale_core(P)
    for sx in (-1, 1):
        d = smin(d, sd_ellipsoid_rot(P, (sx * 0.094, 0.266, 0.527), (0.102, 0.023, 0.044),
                                     _FLUKE_R[sx]), 0.03)
        d = smin(d, sd_ellipsoid_rot(P, (sx * 0.198, -0.085, 0.175), (0.092, 0.03, 0.047),
                                     _FLIP_R[sx]), 0.03)
    return d


def _water_sdf(P):
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    rho = np.sqrt(x * x + y * y)
    th = np.arctan2(y, x)
    w = np.clip(rho / 0.12, 0.0, 1.0)
    rim = 0.305 + 0.017 * np.cos(7 * th) * w
    top = WATER_Z + 0.014 * np.sin(5 * th + 0.7) * np.clip(rho / 0.3, 0.0, 1.0) ** 2
    d = smax(rho - rim, z - top, 0.035)
    return smax(d, -z, 0.004)


def _foam_caps(P):
    """Rounded white foam patches on the five wave crests along the rim."""
    s = _water_sdf(P)
    shell = np.maximum(s - 0.006, -(s + 0.012))
    rho = np.sqrt(P[:, 0] ** 2 + P[:, 1] ** 2)
    ph = (5 * np.arctan2(P[:, 1], P[:, 0]) + 0.7 - math.pi / 2 + math.pi) % TAU - math.pi
    blob = (np.sqrt((ph / 5.0 * rho / 0.048) ** 2 + ((rho - 0.3) / 0.045) ** 2) - 1.0) * 0.045
    d = smax(shell, blob, 0.015)
    return smax(d, (WATER_Z - 0.024) - P[:, 2], 0.01)


def _foam_collar(P):
    """Foam ring where the whale breaks the water surface (whale frame)."""
    w = _whale_sdf(P)
    return smax(np.abs(w - 0.01) - 0.011, np.abs(P[:, 2] - (WATER_Z + 0.004)) - 0.009, 0.008)


def token_whale():
    sdf = _whale_sdf
    # the whale and everything on it is built facing -Y, then turned as one
    whale = [sdf_part('whale_body', sdf, (-0.33, -0.34, 0.0), (0.33, 0.33, 0.62), 0.008,
                      ['PlayerColor'], target_tris=3300)]
    whale.append(sdf_part('whale_collar', _foam_collar, (-0.3, -0.36, 0.06), (0.3, 0.26, 0.12),
                          0.005, ['White'], target_tris=360))
    whale.append(skin_patch('whale_belly', _whale_core, ['whale_Belly'], 0.0, 0.186, 0.118, 0.066,
                            target_tris=400, y_max=-0.15))
    for sx in (-1, 1):
        whale.append(stick_on(sdf, sx * 0.102, 0.33, (0.036, 0.021, 0.045), ['Ink'], 'whale_eye',
                              lift=0.002, segs=14, rings=8))
        whale.append(stick_on(sdf, sx * 0.102 - 0.013, 0.346, (0.012, 0.008, 0.014), ['White'],
                              'whale_glint', lift=0.022, segs=8, rings=5))
        whale.append(stick_on(sdf, sx * 0.162, 0.28, (0.04, 0.018, 0.024), ['whale_Blush'],
                              'whale_blush', lift=-0.011, segs=12, rings=5))
    smile = [(0.044 * math.sin(a * DEG), 0.28 - 0.017 * math.cos(a * DEG))
             for a in np.linspace(-62, 62, 7)]
    whale.append(tube('whale_smile', ['Ink'], surface_path(sdf, smile, 0.002), 0.007, segs=7))
    # water spout: column, splash crown, drops
    top = sdf_raycast(sdf, (0.0, -0.07, 1.0), (0, 0, -1))
    zt = top.z + 0.27
    whale.append(capsule('whale_spout', ['whale_Spout'], (0, top.y, top.z - 0.01),
                         (0, top.y, zt), 0.03, segs=10, rings=2, radius_b=0.021))
    whale.append(uv_sphere('whale_spout_top', ['whale_Spout'], center=(0, top.y, zt + 0.008),
                           radii=(0.036, 0.036, 0.032), segs=12, rings=7))
    for k in range(5):
        a = (k * 72 + 90) * DEG
        ca, sa = math.cos(a), math.sin(a)
        path = [(0.0, top.y, zt), (0.047 * ca, top.y + 0.047 * sa, zt + 0.032),
                (0.092 * ca, top.y + 0.092 * sa, zt + 0.024),
                (0.121 * ca, top.y + 0.121 * sa, zt - 0.012),
                (0.131 * ca, top.y + 0.131 * sa, zt - 0.052)]
        whale.append(tube('whale_splash', ['whale_Spout'], path, 0.02,
                          radii=[0.022, 0.019, 0.016, 0.014, 0.012], segs=6))
        whale.append(uv_sphere('whale_drop', ['whale_Spout'],
                               center=(0.131 * ca, top.y + 0.131 * sa, zt - 0.072),
                               radii=(0.021, 0.021, 0.027), segs=8, rings=5))
    R = Matrix.Rotation(WHALE_TURN * DEG, 4, 'Z')
    parts = [place(o, R) for o in whale]
    # the little sea it jumps out of
    parts.append(sdf_part('whale_water', _water_sdf, (-0.34, -0.34, -0.01), (0.34, 0.34, 0.13),
                          0.008, ['whale_Water'], target_tris=1000))
    parts.append(sdf_part('whale_caps', _foam_caps, (-0.34, -0.34, 0.04), (0.34, 0.34, 0.13),
                          0.0055, ['White'], target_tris=320))
    return finish('token_whale', parts)


# --------------------------------------------------------------------------
# token_dragon  ("Hoard Keeper")
# --------------------------------------------------------------------------

# tail spine (x, y, z, radius): from the back, round the right side, curling up
_TAIL = [(0.0, 0.15, 0.2, 0.066), (0.13, 0.19, 0.158, 0.055), (0.245, 0.12, 0.135, 0.045),
         (0.29, 0.0, 0.135, 0.037), (0.276, -0.115, 0.15, 0.031), (0.245, -0.18, 0.19, 0.025),
         (0.236, -0.165, 0.245, 0.021), (0.254, -0.115, 0.262, 0.018)]
_EAR_R3 = {sx: np.array(Matrix.Rotation(sx * 25 * DEG, 3, 'Z') @
                        Matrix.Rotation(sx * -20 * DEG, 3, 'Y')) for sx in (-1, 1)}
_PILE_SIDE = catmull_rom([(0.318, 0.0), (0.312, 0.024), (0.278, 0.068), (0.2, 0.108),
                          (0.1, 0.13), (0.0, 0.136)], samples=2)
_WING = [(0.0, 0.0), (0.06, 0.13), (0.17, 0.16), (0.137, 0.11), (0.15, 0.07), (0.104, 0.068),
         (0.085, 0.03), (0.045, 0.035)]


def _dragon_body(P):
    d = sd_ellipsoid(P, (0.0, 0.035, 0.3), (0.158, 0.142, 0.172))
    d = smin(d, sd_ellipsoid(P, (0.0, -0.03, 0.6), (0.178, 0.158, 0.15)), 0.08)       # head
    return smin(d, sd_ellipsoid(P, (0.0, -0.165, 0.553), (0.104, 0.08, 0.07)), 0.05)  # snout


def _dragon_sdf(P):
    d = _dragon_body(P)
    for sx in (-1, 1):
        d = smin(d, sd_ellipsoid(P, (sx * 0.128, -0.03, 0.2), (0.082, 0.1, 0.075)), 0.05)
        d = smin(d, sd_ellipsoid(P, (sx * 0.118, -0.14, 0.14), (0.054, 0.075, 0.036)), 0.035)
        d = smin(d, sd_round_cone(P, (sx * 0.125, -0.05, 0.4), (sx * 0.085, -0.135, 0.315), 0.04,
                                  0.032), 0.035)
        d = smin(d, sd_ellipsoid_rot(P, (sx * 0.166, 0.02, 0.665), (0.046, 0.014, 0.027),
                                     _EAR_R3[sx]), 0.025)
    tail = np.full(len(P), 10.0)
    for (x0, y0, z0, r0), (x1, y1, z1, r1) in zip(_TAIL[:-1], _TAIL[1:]):
        tail = np.minimum(tail, sd_round_cone(P, (x0, y0, z0), (x1, y1, z1), r0, r1))
    return smin(d, tail, 0.045)


def token_dragon():
    sdf = _dragon_sdf
    parts = [sdf_part('dragon_body', sdf, (-0.34, -0.29, 0.05), (0.34, 0.3, 0.8), 0.0075,
                      ['PlayerColor'], target_tris=3100)]
    parts.append(skin_patch('dragon_belly', _dragon_body, ['dragon_Belly'], 0.0, 0.29, 0.1, 0.125,
                            target_tris=300))
    # face
    for sx in (-1, 1):
        parts.append(stick_on(sdf, sx * 0.08, 0.635, (0.042, 0.024, 0.054), ['Ink'], 'dragon_eye',
                              lift=0.003, segs=12, rings=8))
        parts.append(stick_on(sdf, sx * 0.08 - 0.014, 0.656, (0.014, 0.009, 0.016), ['White'],
                              'dragon_glint', lift=0.026, segs=8, rings=6))
        parts.append(stick_on(sdf, sx * 0.134, 0.565, (0.04, 0.018, 0.024), ['dragon_Blush'],
                              'dragon_blush', lift=-0.011, segs=12, rings=6))
        parts.append(stick_on(sdf, sx * 0.034, 0.59, (0.014, 0.01, 0.01), ['Ink'],
                              'dragon_nostril', lift=-0.002, segs=8, rings=5))
    smile = [(0.044 * math.sin(a * DEG), 0.551 - 0.014 * math.cos(a * DEG))
             for a in np.linspace(-60, 60, 7)]
    parts.append(tube('dragon_smile', ['Ink'], surface_path(sdf, smile, 0.002), 0.0075, segs=7))
    # curved horns
    for sx in (-1, 1):
        path = [(sx * 0.068, 0.0, 0.69), (sx * 0.085, 0.03, 0.755), (sx * 0.1, 0.07, 0.81),
                (sx * 0.112, 0.12, 0.838)]
        parts.append(tube('dragon_horn', ['dragon_Horn'], path, 0.03,
                          radii=[0.034, 0.029, 0.021, 0.011], segs=9))
    # little claws
    for sx in (-1, 1):
        for dx in (-0.02, 0.02):
            hit = sdf_raycast(sdf, (sx * 0.118 + dx, -1.0, 0.128), (0, 1, 0))
            parts.append(uv_sphere('dragon_claw', ['dragon_Horn'], center=hit, radii=(0.014,) * 3,
                                   segs=8, rings=4))
    # spikes down the back and along the tail
    spikes = []
    for z in (0.69, 0.575, 0.46):
        hit = sdf_raycast(sdf, (0.0, 1.0, z), (0, -1, 0))
        spikes.append((hit, sdf_normal(sdf, hit), 0.03))
    for i in (1, 2, 3):
        x, y, z, _ = _TAIL[i]
        hit = sdf_raycast(sdf, Vector((x, y, z + 0.4)), (0, 0, -1))
        spikes.append((hit, sdf_normal(sdf, hit), 0.022))
    for (hit, n, rb) in spikes:
        parts.append(capsule('dragon_spike', ['dragon_Horn'], hit - n * 0.01, hit + n * (rb * 1.7),
                             rb, segs=8, rings=2, radius_b=rb * 0.25))
    # spade tip on the tail
    (x0, y0, z0, _), (x1, y1, z1, _) = _TAIL[-2], _TAIL[-1]
    tdir = Vector((x1 - x0, y1 - y0, z1 - z0)).normalized()
    spade = extrude_outline('dragon_spade', [(0.0, 0.0), (0.032, -0.034), (0.078, 0.0),
                                              (0.032, 0.034)], 0.014, ['dragon_Horn'],
                            bevel=0.005, segments=2)
    place(spade, Matrix.Translation(Vector((x1, y1, z1)) - tdir * 0.012) @
          frame_from(tdir, (0, 0, 1)).to_4x4())
    parts.append(spade)
    # little bat wings spread at the shoulders
    for sx in (-1, 1):
        wg = extrude_outline('dragon_wing', [(x * 1.35, z * 1.35) for (x, z) in _WING[::-1]], 0.024,
                             ['PlayerColor'], bevel=0.009, segments=2)
        Rw = frame_from((0.9, 0.42, 0.12), (0.0, 0.15, 1.0))
        if sx < 0:
            Rw = Matrix.Diagonal((-1, 1, 1)) @ Rw
        place(wg, Matrix.Translation((sx * 0.05, 0.085, 0.43)) @ Rw.to_4x4())
        parts.append(wg)

    # the hoard: lumpy gold mound, coins scattered on it, two little stacks
    def lumps(r, z, th):
        w = min(1.0, max(0.0, (r - 0.05) / 0.1))
        return r * (1.0 + w * (0.035 * math.sin(5 * th + 0.3) + 0.025 * math.sin(11 * th + 1.7)))

    parts.append(lathe('dragon_pile', [(0.0, 0.0)] + _PILE_SIDE, ['Gold'], segs=32,
                       radial_fn=lumps, sharp_angle=None))
    side_z = sorted(_PILE_SIDE, key=lambda p: p[1])
    rng = random.Random(4242)
    placed = []
    tries = 0
    while len(placed) < 12 and tries < 4000:
        tries += 1
        th = rng.uniform(0, TAU)
        if math.sin(th) > 0.3 and rng.random() < 0.75:      # favour the visible front half
            continue
        z = rng.uniform(0.012, 0.11)
        p, n = lathe_point(side_z, z, th)
        rl = math.hypot(p.x, p.y)
        if rl < 0.16:
            continue
        p = Vector((lumps(rl, z, th) * math.cos(th), lumps(rl, z, th) * math.sin(th), z))
        if any((p - q).length < 0.1 for q in placed):
            continue
        placed.append(p)
        tilt = Matrix.Rotation(rng.uniform(-0.35, 0.35), 3, 'X') @ \
            Matrix.Rotation(rng.uniform(-0.35, 0.35), 3, 'Y')
        nn = (tilt @ n).normalized()
        c = coin_lo('dragon_coin', rng.uniform(0.048, 0.058), 0.011)
        place(c, Matrix.Translation(p + n * 0.006) @ rot_to(nn).to_4x4())
        parts.append(c)
    for (x, y, k, a0) in ((-0.2, -0.205, 3, 0.2), (-0.255, 0.12, 2, 1.1)):
        for j in range(k):
            c = coin_lo('dragon_stack', 0.056, 0.011)
            place(c, Matrix.Translation((x + 0.006 * math.sin(j * 2.1 + a0),
                                         y + 0.006 * math.cos(j * 1.7 + a0), 0.011 + 0.0225 * j)))
            parts.append(c)
    return finish('token_dragon', parts)


BUILDERS = [
    ('token_die', token_die),
    ('token_cone', token_cone),
    ('token_hydrant', token_hydrant),
    ('token_rook', token_rook),
    ('token_frog', token_frog),
    ('token_bulb', token_bulb),
    ('token_skyscraper', token_skyscraper),
    ('token_key', token_key),
    ('token_whale', token_whale),
    ('token_dragon', token_dragon),
]
