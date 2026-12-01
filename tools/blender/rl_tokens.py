"""tokens.glb: 12 original player tokens (designer-vinyl style).

Blender space: Z up, front = -Y.  Each builder returns one joined mesh object
whose name is the glTF node name.  Every token carries a `PlayerColor`
material that the game tints at runtime.  Tokens keep their modelled
vertical axis at x=0,y=0 (origin='axis') and rest on z=0.
"""
import math
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

from rl_common import (DEG, TAU, arc, assemble, bm_to_lists, canonical, capsule, catmull_rom,
                       convex_hull, ensure_outward, extrude_outline, fillet, lathe, mesh_object,
                       rot_to, rounded_box,
                       sd_capsule, sd_round_cone, sdf_grad, sdf_mesh, sdf_normal, sdf_raycast,
                       smax, smin, torus, transform, tube, uv_sphere)

COL = 'tokens'


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------


def surface_frame(n, up=(0, 0, 1)):
    """Rotation whose local Y axis is the surface normal n and local Z is 'up'-ish."""
    n = Vector(n).normalized()
    u = Vector(up)
    if abs(u.dot(n)) > 0.98:
        u = Vector((0, 1, 0))
    t2 = (u - n * u.dot(n)).normalized()
    t1 = n.cross(t2).normalized()
    return Matrix((t1, n, t2)).transposed()


def stick_on(sdf, x, z, radii, mats, name, lift=0.0, up=(0, 0, 1), segs=20, rings=12,
             y_start=-1.5):
    """Place an ellipsoid on the front of an SDF surface (ray along +Y at x, z).

    radii = (width, depth, height); depth is along the surface normal.  The
    centre sits `lift` above the surface (negative = sunk in).
    """
    hit = sdf_raycast(sdf, Vector((x, y_start, z)), (0, 1, 0))
    n = sdf_normal(sdf, hit)
    R = surface_frame(n, up)
    c = hit + n * lift
    return uv_sphere(name, mats, center=c, radii=radii, segs=segs, rings=rings, rot=R)


def lathe_point(side, z, theta):
    """Point + outward normal on a lathe surface given its (r, z) side curve
    (z increasing) at height z and angle theta (radians)."""
    zs = np.array([p[1] for p in side])
    rs = np.array([p[0] for p in side])
    r = float(np.interp(z, zs, rs))
    dz = 0.004
    drdz = (float(np.interp(z + dz, zs, rs)) - float(np.interp(z - dz, zs, rs))) / (2 * dz)
    c, s = math.cos(theta), math.sin(theta)
    p = Vector((r * c, r * s, z))
    n = Vector((c, s, -drdz)).normalized()
    return p, n


def pol(r, a_deg, z):
    a = a_deg * DEG
    return (r * math.cos(a), r * math.sin(a), z)


def finish(name, parts):
    """Join a token: axis-centred, resting on z=0, inside the 0.8 x 1.0 x 0.8 envelope."""
    return assemble(name, parts, COL, origin='axis', fit=(0.4, 1.0))


def closed_rounded_rect(r0, r1, z0, z1, rad, seg_deg=12):
    """Closed (r, z) loop for a lathe ring with rounded corners (CCW)."""
    rm = (r0 + r1) / 2
    pts = [(rm, z0), (r1, z0), (r1, z1), (r0, z1), (r0, z0), (rm, z0)]
    return fillet(pts, [0, rad, rad, rad, rad, 0], max_seg_deg=seg_deg)[:-1]


# --------------------------------------------------------------------------
# token_pawn
# --------------------------------------------------------------------------


def token_pawn():
    head_c, head_r = 0.772, 0.228
    base = fillet([(0.0, 0.0), (0.335, 0.0), (0.352, 0.07), (0.30, 0.118)],
                  [0, 0.035, 0.03, 0], max_seg_deg=12)
    skirt = catmull_rom([(0.30, 0.118), (0.238, 0.19), (0.193, 0.285), (0.166, 0.385),
                         (0.150, 0.47), (0.134, 0.53), (0.118, 0.56)], samples=4)
    head = arc((0.0, head_c), head_r, -58, 90, 20)
    body = lathe('pawn_body', base + skirt[1:] + head, ['PlayerColor'], segs=48, sharp_angle=50)
    collar = lathe('pawn_collar',
                   fillet([(0.0, 0.528), (0.212, 0.528), (0.212, 0.596), (0.0, 0.596)],
                          [0, 0.03, 0.03, 0], max_seg_deg=12),
                   ['Gold'], segs=48, sharp_angle=50)
    return finish('token_pawn', [body, collar])


# --------------------------------------------------------------------------
# token_rocket
# --------------------------------------------------------------------------


def token_rocket():
    parts = []
    side = catmull_rom([(0.14, 0.15), (0.197, 0.214), (0.228, 0.30), (0.238, 0.39),
                        (0.229, 0.49), (0.201, 0.585), (0.159, 0.664), (0.12, 0.722)],
                       samples=4)
    parts.append(lathe('rocket_body', [(0.0, 0.15)] + side + [(0.0, 0.722)], ['PlayerColor'],
                       segs=48, sharp_angle=50))
    nose = (fillet([(0.0, 0.70), (0.134, 0.70), (0.134, 0.735)], [0, 0.014, 0],
                   max_seg_deg=18)[:-1]
            + catmull_rom([(0.134, 0.735), (0.127, 0.785), (0.108, 0.842), (0.079, 0.898),
                           (0.045, 0.944), (0.0, 0.966)], samples=4))
    parts.append(lathe('rocket_nose', nose, ['rocket_Fins'], segs=48, sharp_angle=50))
    parts.append(torus('rocket_band', ['Chrome'], 0.131, 0.014, segs=48, csegs=8,
                       center=(0, 0, 0.703)))
    parts.append(uv_sphere('rocket_tip', ['Chrome'], center=(0, 0, 0.963), radii=(0.029,) * 3,
                           segs=16, rings=10))
    noz = fillet([(0.0, 0.085), (0.08, 0.085), (0.106, 0.045), (0.132, 0.05), (0.095, 0.175),
                  (0.0, 0.175)], [0, 0.0, 0.008, 0.012, 0, 0], max_seg_deg=18)
    parts.append(lathe('rocket_nozzle', noz, ['Chrome'], segs=36, sharp_angle=40))
    # three chunky swept fins standing on the ground (one at the back, two front-sides)
    outline = fillet([(0.10, 0.12), (0.235, 0.075), (0.298, 0.0), (0.386, 0.0), (0.397, 0.085),
                      (0.37, 0.23), (0.30, 0.37), (0.21, 0.48), (0.10, 0.535)],
                     [0, 0.06, 0.03, 0.03, 0.06, 0.1, 0.08, 0.05, 0], max_seg_deg=14)
    for ang in (90, 210, 330):
        fin = extrude_outline('rocket_fin', outline, 0.066, ['rocket_Fins'], bevel=0.027,
                              segments=4)
        transform(fin, Matrix.Rotation(ang * DEG, 4, 'Z'))
        parts.append(fin)
    # porthole on the front
    p, n = lathe_point(side, 0.43, -math.pi / 2)
    parts.append(torus('rocket_port_rim', ['Chrome'], 0.071, 0.019, segs=32, csegs=10,
                       center=p + n * 0.006, rot=rot_to(n)))
    parts.append(uv_sphere('rocket_port_back', ['Ink'], center=p,
                           radii=(0.064, 0.064, 0.01), segs=24, rings=6, rot=rot_to(n)))
    parts.append(uv_sphere('rocket_port_glass', ['Glass'], center=p - n * 0.004,
                           radii=(0.066, 0.066, 0.028), segs=24, rings=8, rot=rot_to(n)))
    return finish('token_rocket', parts)


# --------------------------------------------------------------------------
# token_crown
# --------------------------------------------------------------------------


def token_crown():
    parts = []
    N, W = 100, 0.034           # samples around, wall thickness
    ZB, HP = 0.215, 0.27        # band (valley) height, point height
    PEAK0 = 270.0 * DEG         # a point faces the front (-Y)

    def rmid(z):
        return 0.282 + 0.05 * (z / 0.5)

    def ztop(th):
        u = ((th - PEAK0) * 5 / TAU + 0.5) % 1.0
        return ZB + HP * (1 - abs(2 * u - 1)) ** 1.7

    hw = W / 2
    verts, faces = [], []
    M = None
    for i in range(N):
        th = TAU * i / N
        zt = ztop(th)
        sec = []
        for a in np.linspace(180, 360, 5)[:-1]:                 # bottom round
            sec.append((rmid(hw) + hw * math.cos(a * DEG), hw + hw * math.sin(a * DEG)))
        for z in np.linspace(hw, zt - hw, 4)[:-1]:              # outer wall
            sec.append((rmid(z) + hw, z))
        for a in np.linspace(0, 180, 8)[:-1]:                   # top round
            sec.append((rmid(zt - hw) + hw * math.cos(a * DEG), zt - hw + hw * math.sin(a * DEG)))
        for z in np.linspace(zt - hw, hw, 4)[:-1]:              # inner wall
            sec.append((rmid(z) - hw, z))
        M = len(sec)
        for (r, z) in sec:
            verts.append((r * math.cos(th), r * math.sin(th), z))
    for i in range(N):
        i2 = (i + 1) % N
        for j in range(M):
            j2 = (j + 1) % M
            faces.append((j * 1 + i * M, j + i2 * M, j2 + i2 * M, j2 + i * M))
    # section loop is CCW in (r, z), same winding as lathe() -> outward normals
    parts.append(ensure_outward(mesh_object('crown_band', verts, faces, ['Gold'], smooth=True)))
    # rope rings
    parts.append(torus('crown_ring_low', ['Gold'], rmid(0.034) + hw - 0.006, 0.025, segs=56,
                       csegs=10, center=(0, 0, 0.034)))
    parts.append(torus('crown_ring_mid', ['Gold'], rmid(ZB - 0.02) + hw - 0.004, 0.015, segs=56,
                       csegs=8, center=(0, 0, ZB - 0.02)))
    for k in range(5):
        th = PEAK0 + k * TAU / 5
        # pearl on each tip
        zt = ztop(th)
        c = Vector((rmid(zt) * math.cos(th), rmid(zt) * math.sin(th), zt + 0.006))
        parts.append(uv_sphere('crown_tip', ['White'], center=c, radii=(0.036,) * 3, segs=14,
                               rings=8))
        # gem under each point, small pearl under each valley
        zg = 0.118
        for (ang, kind) in ((th, 'gem'), (th + TAU / 10, 'pearl')):
            r = rmid(zg) + hw
            n = Vector((math.cos(ang), math.sin(ang), -0.1)).normalized()
            p = Vector((r * math.cos(ang), r * math.sin(ang), zg))
            if kind == 'gem':
                parts.append(uv_sphere('crown_gem', ['crown_Gem'], center=p - n * 0.006,
                                       radii=(0.04, 0.024, 0.05), segs=18, rings=9,
                                       rot=surface_frame(n)))
            else:
                parts.append(uv_sphere('crown_pearl', ['White'], center=p + n * 0.002,
                                       radii=(0.02,) * 3, segs=12, rings=7))
    # velvet cap, puffing out between the points
    cap_side = catmull_rom([(0.262, 0.07), (0.276, 0.16), (0.296, 0.27), (0.288, 0.36),
                            (0.246, 0.45), (0.172, 0.525), (0.085, 0.566), (0.0, 0.58)],
                           samples=3)

    def puff(r, z, th):
        u = ((th - PEAK0) * 5 / TAU) % 1.0          # 0 at peaks, 0.5 in valleys
        valley = 0.5 - 0.5 * math.cos(TAU * u)
        w = max(0.0, 1.0 - abs(z - 0.31) / 0.16)
        return r * (1.0 + 0.045 * valley * w - 0.02 * (1 - valley) * w)

    parts.append(lathe('crown_cap', [(0.0, 0.07)] + cap_side, ['PlayerColor'], segs=45,
                       radial_fn=puff, sharp_angle=None))
    parts.append(lathe('crown_finial_neck',
                       fillet([(0.0, 0.55), (0.05, 0.55), (0.03, 0.6), (0.0, 0.61)],
                              [0, 0.01, 0.01, 0]), ['Gold'], segs=24))
    parts.append(uv_sphere('crown_finial', ['Gold'], center=(0, 0, 0.632), radii=(0.048,) * 3,
                           segs=20, rings=12))
    return finish('token_crown', parts)


# --------------------------------------------------------------------------
# token_robot
# --------------------------------------------------------------------------


def token_robot():
    P = []
    for sx in (-1, 1):
        P.append(rounded_box('robot_foot', (0.15, 0.2, 0.085), 0.04, ['PlayerColor'], m=3,
                             center=(sx * 0.105, -0.012, 0.0425)))
        P.append(capsule('robot_leg', ['Chrome'], (sx * 0.105, 0, 0.07), (sx * 0.105, 0, 0.17),
                         0.038, segs=16, rings=4))
        P.append(uv_sphere('robot_shoulder', ['Chrome'], center=(sx * 0.196, 0, 0.365),
                           radii=(0.052,) * 3, segs=18, rings=10))
        P.append(capsule('robot_arm', ['PlayerColor'], (sx * 0.215, 0, 0.35),
                         (sx * 0.282, -0.028, 0.238), 0.048, segs=16, rings=4))
        P.append(uv_sphere('robot_hand', ['Chrome'], center=(sx * 0.29, -0.034, 0.214),
                           radii=(0.05,) * 3, segs=18, rings=10))
        ear = lathe('robot_ear', fillet([(0.0, -0.028), (0.07, -0.028), (0.07, 0.028),
                                         (0.0, 0.028)], [0, 0.016, 0.016, 0], max_seg_deg=15),
                    ['Chrome'], segs=24)
        transform(ear, Matrix.Translation((sx * 0.256, 0, 0.645)) @ rot_to((1, 0, 0)).to_4x4())
        P.append(ear)
        P.append(uv_sphere('robot_eye', ['Emissive'], center=(sx * 0.088, -0.206, 0.652),
                           radii=(0.04, 0.013, 0.047), segs=20, rings=10))
    P.append(rounded_box('robot_body', (0.36, 0.28, 0.27), 0.075, ['PlayerColor'], m=3,
                         center=(0, 0, 0.29)))
    P.append(rounded_box('robot_chest', (0.17, 0.04, 0.11), 0.02, ['White'], m=2,
                         center=(0, -0.134, 0.30)))
    P.append(uv_sphere('robot_light', ['Emissive'], center=(0, -0.155, 0.30),
                       radii=(0.03, 0.01, 0.03), segs=16, rings=8))
    P.append(capsule('robot_neck', ['Chrome'], (0, 0, 0.405), (0, 0, 0.48), 0.052, segs=20,
                     rings=3))
    P.append(rounded_box('robot_head', (0.5, 0.38, 0.34), 0.1, ['PlayerColor'], m=4,
                         center=(0, 0, 0.645)))
    P.append(rounded_box('robot_visor', (0.40, 0.06, 0.18), 0.05, ['robot_Visor'], m=3,
                         center=(0, -0.178, 0.648)))
    P.append(lathe('robot_ant_base', fillet([(0.0, 0.8), (0.05, 0.8), (0.045, 0.835),
                                             (0.0, 0.835)], [0, 0.0, 0.012, 0]),
                   ['Chrome'], segs=24))
    P.append(capsule('robot_ant', ['Chrome'], (0, 0, 0.82), (0, 0, 0.9), 0.014, segs=12, rings=3))
    P.append(uv_sphere('robot_ant_ball', ['Emissive'], center=(0, 0, 0.932), radii=(0.044,) * 3,
                       segs=20, rings=12))
    return finish('token_robot', P)


# --------------------------------------------------------------------------
# token_ghost
# --------------------------------------------------------------------------


def _ghost_sdf(P):
    body = sd_round_cone(P, (0, 0, 0.25), (0, 0, 0.60), 0.305, 0.285)
    th = np.arctan2(P[:, 1], P[:, 0])
    rho = np.sqrt(P[:, 0] ** 2 + P[:, 1] ** 2)
    wave = 0.5 + 0.5 * np.cos(6 * th + math.pi / 2)
    # scalloped hem; the wave fades out towards the axis (theta is undefined there)
    zcut = 0.14 - 0.125 * wave ** 1.6 * np.clip((rho - 0.06) / 0.16, 0.0, 1.0)
    d = smax(body, zcut - P[:, 2], 0.05)
    arm_l = sd_capsule(P, (-0.22, -0.01, 0.43), (-0.335, -0.075, 0.545), 0.062)
    arm_r = sd_capsule(P, (0.22, -0.01, 0.43), (0.335, -0.075, 0.545), 0.062)
    return smin(d, np.minimum(arm_l, arm_r), 0.07)


def token_ghost():
    sdf = _ghost_sdf
    body = sdf_mesh('ghost_body', sdf, (-0.45, -0.45, -0.02), (0.45, 0.45, 0.95), 0.0105,
                    ['PlayerColor'], target_tris=6000)
    parts = [body]
    for sx in (-1, 1):
        parts.append(stick_on(sdf, sx * 0.108, 0.625, (0.05, 0.03, 0.074), ['Ink'],
                              'ghost_eye', lift=0.004))
        parts.append(stick_on(sdf, sx * 0.108 - 0.016, 0.655, (0.016, 0.01, 0.018), ['White'],
                              'ghost_glint', lift=0.027, segs=12, rings=8))
        parts.append(stick_on(sdf, sx * 0.21, 0.535, (0.054, 0.022, 0.031), ['ghost_Blush'],
                              'ghost_blush', lift=-0.013, segs=16, rings=8))
    parts.append(stick_on(sdf, 0.0, 0.52, (0.032, 0.022, 0.026), ['Ink'], 'ghost_mouth',
                          lift=-0.01, segs=16, rings=8))
    return finish('token_ghost', parts)


# --------------------------------------------------------------------------
# token_gem
# --------------------------------------------------------------------------


def token_gem():
    parts = []
    Rg, hc, hp, g = 0.35, 0.15, 0.30, 0.024
    rt = 0.56 * Rg
    z_cul = 0.17
    zg0 = z_cul + hp
    zg1 = zg0 + g
    zt = zg1 + hc
    pts = [(0.0, 0.0, z_cul)]
    for k in range(8):
        pts.append(pol(rt, k * 45 + 22.5, zt))                    # table octagon
        pts.append(pol(0.8 * Rg, k * 45, zg1 + 0.56 * hc))        # star / kite junctions
        pts.append(pol(0.47 * Rg, k * 45 + 22.5, zg0 - 0.56 * hp))  # pavilion breaks
    for k in range(16):
        pts.append(pol(Rg, k * 22.5 + 11.25, zg1))                # girdle
        pts.append(pol(Rg, k * 22.5 + 11.25, zg0))
    parts.append(convex_hull('gem_stone', pts, ['PlayerColor'], smooth=False))
    ped = fillet([(0.0, 0.0), (0.2, 0.0), (0.2, 0.045), (0.12, 0.075), (0.058, 0.115),
                  (0.052, 0.17), (0.09, 0.215), (0.19, 0.305), (0.205, 0.33), (0.17, 0.335),
                  (0.0, 0.22)],
                 [0, 0.03, 0.02, 0.03, 0.02, 0.02, 0.02, 0.03, 0.01, 0.01, 0], max_seg_deg=12)
    parts.append(lathe('gem_pedestal', ped, ['Gold'], segs=48, sharp_angle=50))
    for k in range(6):
        a = k * 60 * DEG
        c, s = math.cos(a), math.sin(a)
        path = [(0.172, 0.31), (0.24, 0.375), (0.305, 0.44), (0.356, 0.482), (0.352, 0.505),
                (0.33, 0.52)]
        parts.append(tube('gem_prong', ['Gold'], [(r * c, r * s, z) for (r, z) in path], 0.016,
                          segs=10))
    return finish('token_gem', parts)


# --------------------------------------------------------------------------
# token_ufo
# --------------------------------------------------------------------------


def token_ufo():
    parts = []
    under = [(0.0, 0.25)] + catmull_rom([(0.09, 0.252), (0.2, 0.268), (0.29, 0.297),
                                         (0.352, 0.33)], samples=3)
    rim = catmull_rom([(0.352, 0.33), (0.38, 0.345), (0.389, 0.366), (0.382, 0.387),
                       (0.356, 0.4)], samples=3)
    deck = catmull_rom([(0.356, 0.4), (0.3, 0.417), (0.25, 0.43), (0.21, 0.44),
                        (0.12, 0.45), (0.0, 0.452)], samples=3)
    prof = under + rim[1:] + deck[1:]
    seg_mats = [1] * (len(under) - 1) + [1] * (len(rim) - 1) + [0] * (len(deck) - 1)
    parts.append(lathe('ufo_saucer', prof, ['PlayerColor', 'Chrome'], segs=56,
                       seg_mats=seg_mats, sharp_angle=30))
    for k in range(10):
        a = (k * 36 + 18) * DEG
        parts.append(uv_sphere('ufo_light', ['Emissive'],
                               center=(0.383 * math.cos(a), 0.383 * math.sin(a), 0.366),
                               radii=(0.024,) * 3, segs=12, rings=7))
    dome_r = 0.2
    dome = [(0.0, 0.44), (dome_r, 0.44)] + arc((0.0, 0.444), dome_r, 0, 90, 14)[1:]
    parts.append(lathe('ufo_dome', dome, ['Glass'], segs=44, sharp_angle=50))
    parts.append(torus('ufo_collar', ['Chrome'], dome_r + 0.002, 0.017, segs=44, csegs=8,
                       center=(0, 0, 0.45)))
    # tiny alien waving from the cockpit
    # everything stays inside the dome sphere (centre z=0.444, r=0.2)
    parts.append(capsule('ufo_alien_body', ['ufo_Alien'], (0, 0.03, 0.452), (0, 0.03, 0.49),
                         0.055, segs=16, rings=3))
    parts.append(uv_sphere('ufo_alien_head', ['ufo_Alien'], center=(0, 0.015, 0.54),
                           radii=(0.078, 0.07, 0.066), segs=20, rings=10))
    for sx in (-1, 1):
        parts.append(uv_sphere('ufo_alien_eye', ['Ink'], center=(sx * 0.031, -0.045, 0.549),
                               radii=(0.022, 0.012, 0.028), segs=12, rings=7))
        parts.append(capsule('ufo_alien_stalk', ['ufo_Alien'], (sx * 0.03, 0.015, 0.59),
                             (sx * 0.066, 0.01, 0.607), 0.009, segs=8, rings=2))
        parts.append(uv_sphere('ufo_alien_bobble', ['ufo_Alien'], center=(sx * 0.07, 0.01, 0.61),
                               radii=(0.015,) * 3, segs=10, rings=6))
    parts.append(capsule('ufo_antenna', ['Chrome'], (0, 0, 0.635), (0, 0, 0.68), 0.01, segs=8,
                         rings=2))
    parts.append(uv_sphere('ufo_antenna_ball', ['Emissive'], center=(0, 0, 0.69),
                           radii=(0.024,) * 3, segs=12, rings=7))
    # tractor beam column + emitter
    beam = fillet([(0.0, 0.0), (0.145, 0.0), (0.14, 0.022), (0.07, 0.25), (0.0, 0.25)],
                  [0, 0.014, 0.01, 0, 0], max_seg_deg=18)
    parts.append(lathe('ufo_beam', beam, ['ufo_Beam'], segs=36, sharp_angle=40))
    parts.append(uv_sphere('ufo_emitter', ['Emissive'], center=(0, 0, 0.252),
                           radii=(0.078, 0.078, 0.02), segs=20, rings=6))
    return finish('token_ufo', parts)


# --------------------------------------------------------------------------
# token_planet
# --------------------------------------------------------------------------


def token_planet():
    parts = []
    C, R = 0.63, 0.29

    def band(phi, c, w):
        x = (phi - c) / w
        return math.cos(x * math.pi / 2) ** 2 if abs(x) < 1 else 0.0

    prof = []
    nphi = 52
    for k in range(nphi + 1):
        phi = -90 + 180 * k / nphi
        bump = 0.007 * (band(phi, 16, 9) + band(phi, -20, 7) + band(phi, 47, 6))
        r = R + bump
        prof.append((max(0.0, r * math.cos(phi * DEG)), C + r * math.sin(phi * DEG)))
    prof[0] = (0.0, C - R)
    prof[-1] = (0.0, C + R)
    parts.append(lathe('planet_ball', prof, ['PlayerColor'], segs=44, sharp_angle=None))
    tilt = Matrix.Translation((0, 0, C)) @ Matrix.Rotation(22 * DEG, 4, 'Y') @ \
        Matrix.Rotation(-9 * DEG, 4, 'X')
    ring = lathe('planet_ring', closed_rounded_rect(0.35, 0.394, -0.014, 0.014, 0.012, 30),
                 ['Gold'], segs=72, closed=True, sharp_angle=None)
    transform(ring, tilt)
    parts.append(ring)
    ring2 = lathe('planet_ring_inner', closed_rounded_rect(0.318, 0.339, -0.008, 0.008, 0.007, 45),
                  ['White'], segs=64, closed=True, sharp_angle=None)
    transform(ring2, tilt)
    parts.append(ring2)
    stand = fillet([(0.0, 0.0), (0.125, 0.0), (0.128, 0.03), (0.05, 0.055), (0.026, 0.075),
                    (0.026, 0.33), (0.058, 0.35), (0.06, 0.36), (0.0, 0.37)],
                   [0, 0.02, 0.015, 0.025, 0.015, 0.012, 0.008, 0.0, 0], max_seg_deg=18)
    parts.append(lathe('planet_stand', stand, ['Chrome'], segs=32, sharp_angle=50))
    return finish('token_planet', parts)


# --------------------------------------------------------------------------
# token_donut
# --------------------------------------------------------------------------

DONUT_R, DONUT_RH, DONUT_RV = 0.24, 0.135, 0.125
DONUT_ZC = 0.29 + DONUT_RV
ICING_T = 0.026


def _donut_drips():
    rng = random.Random(1307)
    drips = []
    n = 8
    for i in range(n):
        th = TAU * (i + rng.uniform(-0.25, 0.25)) / n
        drips.append((th, rng.uniform(0.35, 0.8), rng.uniform(0.12, 0.2)))
    return drips


def _icing_sdf_factory():
    drips = _donut_drips()

    def sdf(P):
        q = P - np.array([0.0, 0.0, DONUT_ZC])
        rho = np.sqrt(q[:, 0] ** 2 + q[:, 1] ** 2)
        qx, qz = rho - DONUT_R, q[:, 2]
        rh, rv = DONUT_RH, DONUT_RV
        k0 = np.sqrt((qx / rh) ** 2 + (qz / rv) ** 2)
        k1 = np.sqrt((qx / rh ** 2) ** 2 + (qz / rv ** 2) ** 2)
        d_dough = k0 * (k0 - 1.0) / np.maximum(k1, 1e-9)
        psi = np.arctan2(qz, qx)
        th = np.arctan2(q[:, 1], q[:, 0])
        lo = 0.12 + 0.05 * np.sin(5 * th + 0.7)
        for (t0, L, w) in drips:
            dth = (th - t0 + math.pi) % TAU - math.pi
            lo = lo - L * np.sqrt(np.maximum(0.0, 1.0 - (dth / w) ** 2))
        hi = 2.72 + 0.07 * np.sin(3 * th + 1.3)
        reg = np.maximum(lo - psi, psi - hi) * 0.13
        d = smax(d_dough - ICING_T, reg, 0.016)
        return np.maximum(d, -(d_dough + 0.03))

    return sdf


def token_donut():
    parts = []
    stand = fillet([(0.0, 0.0), (0.17, 0.0), (0.17, 0.03), (0.07, 0.07), (0.045, 0.12),
                    (0.045, 0.25), (0.0, 0.25)], [0, 0.02, 0.015, 0.03, 0.02, 0, 0],
                   max_seg_deg=18)
    parts.append(lathe('donut_stand', stand, ['Gold'], segs=36, sharp_angle=50))
    plate = fillet([(0.0, 0.235), (0.12, 0.24), (0.262, 0.268), (0.286, 0.292), (0.272, 0.298),
                    (0.24, 0.287), (0.0, 0.284)], [0, 0.02, 0.02, 0.008, 0.006, 0.02, 0],
                   max_seg_deg=18)
    parts.append(lathe('donut_plate', plate, ['White'], segs=48, sharp_angle=50))
    # dough torus with a lighter equator band
    loop, mats = [], []
    n = 26
    for k in range(n):
        psi = TAU * k / n
        squash = 1.0 if math.sin(psi) >= 0 else 0.92
        loop.append((DONUT_R + DONUT_RH * math.cos(psi), DONUT_ZC + DONUT_RV * math.sin(psi) * squash))
        mid = TAU * (k + 0.5) / n
        mats.append(1 if (math.cos(mid) > 0.9) else 0)
    parts.append(lathe('donut_dough', loop, ['donut_Dough', 'donut_Band'], segs=40, closed=True,
                       seg_mats=mats, sharp_angle=None))
    sdf = _icing_sdf_factory()

    def dough_d(C):
        q = C - np.array([0.0, 0.0, DONUT_ZC])
        rho = np.sqrt(q[:, 0] ** 2 + q[:, 1] ** 2)
        return np.sqrt(((rho - DONUT_R) / DONUT_RH) ** 2 + (q[:, 2] / DONUT_RV) ** 2) - 1.0

    icing = sdf_mesh('donut_icing', sdf, (-0.43, -0.43, DONUT_ZC - 0.17),
                     (0.43, 0.43, DONUT_ZC + 0.17), 0.0075, ['PlayerColor'], target_tris=3800,
                     keep_fn=lambda C: dough_d(C) > -0.12)
    parts.append(icing)
    # sprinkles on top of the icing
    rng = random.Random(2024)
    mats_s = ['White', 'donut_SprinkleA', 'donut_SprinkleB', 'donut_SprinkleC']
    placed = []
    tries = 0
    while len(placed) < 44 and tries < 4000:
        tries += 1
        th = rng.uniform(0, TAU)
        psi = rng.uniform(0.42, 2.5)
        p = np.array([(DONUT_R + (DONUT_RH + ICING_T) * math.cos(psi)) * math.cos(th),
                      (DONUT_R + (DONUT_RH + ICING_T) * math.cos(psi)) * math.sin(th),
                      DONUT_ZC + (DONUT_RV + ICING_T) * math.sin(psi)])
        for _ in range(4):
            d = sdf(p[None, :])[0]
            gr = sdf_grad(sdf, p[None, :], 1e-4)[0]
            p = p - d * gr / max(1e-9, gr @ gr)
        if sdf(p[None, :])[0] > 0.002:
            continue
        if any(np.linalg.norm(p - q) < 0.056 for q in placed):
            continue
        nrm = sdf_normal(sdf, p)
        if nrm.z < 0.15:
            continue
        placed.append(p)
        t1 = Vector((-math.sin(th), math.cos(th), 0.0))
        t1 = (t1 - nrm * t1.dot(nrm)).normalized()
        t2 = nrm.cross(t1)
        a = rng.uniform(0, math.pi)
        dvec = t1 * math.cos(a) + t2 * math.sin(a)
        c = Vector(p) + nrm * 0.0035
        half = 0.019
        parts.append(capsule('donut_sprinkle', [rng.choice(mats_s)], c - dvec * half,
                             c + dvec * half, 0.0095, segs=7, rings=2))
    return finish('token_donut', parts)


# --------------------------------------------------------------------------
# token_icecream
# --------------------------------------------------------------------------

CONE_TIP, CONE_RIM_Z, CONE_RIM_R = 0.085, 0.57, 0.22


def waffle_cone(name, z_tip, z_rim, r_rim, n_cells=10, g=0.18, depth=0.017, rho_min=0.2):
    """Cone with an embossed diamond (waffle) lattice.

    The cone is unrolled into a sector; the lattice is laid out in log-polar
    coordinates so cells stay square; mesh edges follow the groove lines.
    """
    L = math.hypot(z_rim - z_tip, r_rim)
    sinb, cosb = r_rim / L, (z_rim - z_tip) / L
    phi_tot = TAU * sinb
    c = n_cells / phi_tot
    t_min = math.log(rho_min) * c
    knots_f = [0.0, g, 1.0 - g]

    def knots(lo, hi):
        out = []
        for i in range(int(math.floor(lo)) - 1, int(math.ceil(hi)) + 2):
            for f in knots_f:
                out.append((i + f, f == 0.0))
        return out

    A = knots(t_min, n_cells)
    B = knots(0.0, n_cells - t_min)
    verts, groove = {}, {}
    vlist, faces = [], []

    def vid(ia, ib):
        key = (ia, ib)
        if key in verts:
            return verts[key]
        a, ga = A[ia]
        b, gb = B[ib]
        s, t = (a + b) / 2, (a - b) / 2
        tc = min(0.0, max(t_min, t))
        rho = L * math.exp(tc / c)
        th = TAU * s / n_cells
        p = Vector((rho * sinb * math.cos(th), rho * sinb * math.sin(th), z_tip + rho * cosb))
        nrm = Vector((cosb * math.cos(th), cosb * math.sin(th), -sinb))
        if (ga or gb) and t_min < t < 0.0:
            p -= nrm * depth * math.sqrt(rho / L)
        verts[key] = len(vlist)
        vlist.append(p)
        return verts[key]

    for ia in range(len(A) - 1):
        for ib in range(len(B) - 1):
            ts = [(A[x][0] - B[y][0]) / 2 for (x, y) in ((ia, ib), (ia + 1, ib), (ia + 1, ib + 1),
                                                         (ia, ib + 1))]
            ss = [(A[x][0] + B[y][0]) / 2 for (x, y) in ((ia, ib), (ia + 1, ib), (ia + 1, ib + 1),
                                                         (ia, ib + 1))]
            sc = sum(ss) / 4
            if not (0.0 <= sc < n_cells):
                continue
            if min(ts) >= 0.0 or max(ts) <= t_min:
                continue
            faces.append((vid(ia, ib), vid(ia + 1, ib), vid(ia + 1, ib + 1), vid(ia, ib + 1)))
    bm = bmesh.new()
    bv = [bm.verts.new(p) for p in vlist]
    for f in faces:
        try:
            bm.faces.new([bv[i] for i in f])
        except ValueError:
            pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges[:])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    verts, faces = canonical(*bm_to_lists(bm))
    bm.free()
    obj = mesh_object(name, verts, faces, ['icecream_Cone'], smooth=True, sharp_angle=48)
    # make sure normals point outwards (away from the axis)
    m2 = obj.data
    out = sum((p.center.x * p.normal.x + p.center.y * p.normal.y) for p in m2.polygons)
    if out < 0:
        m2.flip_normals()
    return obj


def _scoop_sdf_factory():
    z0 = CONE_RIM_Z

    def sdf(P):
        ball = np.linalg.norm((P - np.array([0, 0, z0 + 0.145])) / np.array([1.0, 1.0, 0.86]),
                              axis=1) * 0.93 - 0.214
        th = np.arctan2(P[:, 1], P[:, 0])
        rho = np.sqrt(P[:, 0] ** 2 + P[:, 1] ** 2)
        tube_r = 0.047 + 0.012 * np.cos(9 * th)
        skirt = np.sqrt((rho - 0.215) ** 2 + (P[:, 2] - (z0 + 0.035)) ** 2) - tube_r
        d = smin(ball, skirt, 0.058)
        for (ang, zl) in ((-62 * DEG, z0 - 0.12), (-130 * DEG, z0 - 0.065), (38 * DEG, z0 - 0.085)):
            ca, sa = math.cos(ang), math.sin(ang)
            r_top = 0.215
            r_bot = CONE_RIM_R * (zl - CONE_TIP) / (CONE_RIM_Z - CONE_TIP) + 0.013
            dr = sd_round_cone(P, (r_top * ca, r_top * sa, z0 + 0.025),
                               (r_bot * ca, r_bot * sa, zl), 0.028, 0.021)
            d = smin(d, dr, 0.03)
        return d

    return sdf


def token_icecream():
    parts = []
    # little goblet holder hugging the cone tip
    holder = fillet([(0.0, 0.0), (0.11, 0.0), (0.11, 0.026), (0.042, 0.052), (0.03, 0.085),
                     (0.04, 0.13), (0.078, 0.212), (0.064, 0.224), (0.0, 0.178)],
                    [0, 0.02, 0.012, 0.018, 0.015, 0.02, 0.007, 0.005, 0],
                    max_seg_deg=18)
    parts.append(lathe('icecream_holder', holder, ['Gold'], segs=36, sharp_angle=50))
    parts.append(waffle_cone('icecream_cone', CONE_TIP, CONE_RIM_Z, CONE_RIM_R))
    parts.append(torus('icecream_rim', ['icecream_Cone'], CONE_RIM_R + 0.002, 0.021, segs=44,
                       csegs=8, center=(0, 0, CONE_RIM_Z + 0.004)))
    sdf = _scoop_sdf_factory()
    parts.append(sdf_mesh('icecream_scoop', sdf, (-0.31, -0.31, CONE_RIM_Z - 0.16),
                          (0.31, 0.31, CONE_RIM_Z + 0.38), 0.0085, ['PlayerColor'],
                          target_tris=3800))
    top = sdf_raycast(sdf, (0, 0, 1.5), (0, 0, -1))
    rc = 0.05
    cz = top.z + rc * 0.55
    cherry = [(0.0, cz - rc)] + arc((0.0, cz), rc, -88, 70, 12)[1:] + \
        catmull_rom([(rc * 0.342, cz + rc * 0.94), (0.008, cz + rc * 0.86), (0.0, cz + rc * 0.8)],
                    samples=3)[1:]
    parts.append(lathe('icecream_cherry', cherry, ['icecream_Cherry'], segs=24, sharp_angle=None))
    stem = [(0.0, 0.0, cz + rc * 0.7), (0.004, 0.0, cz + rc + 0.012), (0.013, 0.0, cz + rc + 0.026),
            (0.027, 0.0, cz + rc + 0.036)]
    parts.append(tube('icecream_stem', ['icecream_Stem'], stem, 0.007, segs=8))
    return finish('token_icecream', parts)


# --------------------------------------------------------------------------
# token_mushroom
# --------------------------------------------------------------------------

CAP_C, CAP_A, CAP_H = 0.48, 0.372, 0.42       # ellipsoid centre z, radius, height


def _cap_point(th, phi):
    """Point / normal on the cap dome ellipsoid at azimuth th, elevation phi."""
    p = Vector((CAP_A * math.cos(phi) * math.cos(th), CAP_A * math.cos(phi) * math.sin(th),
                CAP_C + CAP_H * math.sin(phi)))
    n = Vector(((p.x) / CAP_A ** 2, (p.y) / CAP_A ** 2, (p.z - CAP_C) / CAP_H ** 2)).normalized()
    return p, n


def _cap_project(q):
    d = Vector(q) - Vector((0, 0, CAP_C))
    s = math.sqrt((d.x / CAP_A) ** 2 + (d.y / CAP_A) ** 2 + (d.z / CAP_H) ** 2)
    p = Vector((0, 0, CAP_C)) + d / s
    n = Vector((p.x / CAP_A ** 2, p.y / CAP_A ** 2, (p.z - CAP_C) / CAP_H ** 2)).normalized()
    return p, n


def _spot(name, th, phi, radius, height=0.013, rings=5, segs=20):
    """Raised spot conforming to the cap; its rim dips just under the cap surface."""
    c, n = _cap_point(th, phi)
    up = Vector((0, 0, 1)) if abs(n.z) < 0.95 else Vector((1, 0, 0))
    t1 = up.cross(n).normalized()
    t2 = n.cross(t1)
    verts, faces = [], []
    p0, n0 = _cap_project(c)
    verts.append(p0 + n0 * (height - 0.004))
    for i in range(1, rings + 1):
        rr = radius * i / rings
        h = height * math.sqrt(max(0.0, 1.0 - (rr / radius) ** 2)) ** 0.8 - 0.004
        if i == rings:
            h = -0.006
        for s in range(segs):
            a = TAU * s / segs
            q = c + (t1 * math.cos(a) + t2 * math.sin(a)) * rr
            p, nn = _cap_project(q)
            verts.append(p + nn * h)
    for s in range(segs):
        faces.append((0, 1 + s, 1 + (s + 1) % segs))
    for i in range(rings - 1):
        b0, b1 = 1 + i * segs, 1 + (i + 1) * segs
        for s in range(segs):
            faces.append((b0 + s, b1 + s, b1 + (s + 1) % segs, b0 + (s + 1) % segs))
    obj = mesh_object(name, verts, faces, ['White'], smooth=True)
    me = obj.data
    if sum(p.normal.dot(p.center - Vector((0, 0, CAP_C))) for p in me.polygons) < 0:
        me.flip_normals()
    return obj


def token_mushroom():
    parts = []
    stem_side = catmull_rom([(0.142, 0.0), (0.158, 0.05), (0.166, 0.14), (0.16, 0.26),
                             (0.143, 0.37), (0.124, 0.46), (0.112, 0.515)], samples=4)
    base = fillet([(0.0, 0.0), (0.142, 0.0), (0.158, 0.05)], [0, 0.03, 0], max_seg_deg=15)
    parts.append(lathe('mushroom_stem', base[:-1] + stem_side + [(0.0, 0.515)],
                       ['mushroom_Stem'], segs=40, sharp_angle=50))
    # cap: gills underside -> rolled lip -> dome
    under = catmull_rom([(0.0, 0.497), (0.13, 0.493), (0.25, 0.476), (0.325, 0.457),
                         (0.352, 0.451)], samples=3)
    lip = arc((0.357, 0.486), 0.035, -95, 40, 7)
    dome = []
    for k in range(1, 21):
        phi = (10 + 80 * k / 20) * DEG
        dome.append((CAP_A * math.cos(phi), CAP_C + CAP_H * math.sin(phi)))
    dome[-1] = (0.0, CAP_C + CAP_H)
    prof = under + lip[1:] + dome
    seg_mats = [1] * (len(under) - 1) + [0] * (len(lip) - 1 + len(dome))
    parts.append(lathe('mushroom_cap', prof, ['PlayerColor', 'mushroom_Gills'], segs=56,
                       seg_mats=seg_mats, sharp_angle=55))
    # white spots (seeded layout, one crowning the top)
    spots = [(0.0, 90.0, 0.075)]
    rng = random.Random(77)
    ring1 = [(rng.uniform(-8, 8) + k * 72 + 20, rng.uniform(52, 60), rng.uniform(0.058, 0.07))
             for k in range(5)]
    ring2 = [(rng.uniform(-8, 8) + k * 51.4 + 50, rng.uniform(24, 31), rng.uniform(0.05, 0.062))
             for k in range(7)]
    for (th, phi, r) in spots + ring1 + ring2:
        parts.append(_spot('mushroom_spot', th * DEG, phi * DEG, r))
    # little face on the stem front
    for sx in (-1, 1):
        p, n = lathe_point(stem_side, 0.275, math.atan2(-1.0, sx * 0.37))
        parts.append(uv_sphere('mushroom_eye', ['Ink'], center=p + n * 0.001,
                               radii=(0.022, 0.012, 0.031), segs=14, rings=8,
                               rot=surface_frame(n)))
        p2, n2 = lathe_point(stem_side, 0.289, math.atan2(-1.0, sx * 0.37 - 0.09))
        parts.append(uv_sphere('mushroom_glint', ['White'], center=p2 + n2 * 0.011,
                               radii=(0.007, 0.004, 0.008), segs=8, rings=6,
                               rot=surface_frame(n2)))
        p3, n3 = lathe_point(stem_side, 0.232, math.atan2(-1.0, sx * 0.9))
        parts.append(uv_sphere('mushroom_blush', ['mushroom_Blush'], center=p3 - n3 * 0.008,
                               radii=(0.028, 0.012, 0.016), segs=14, rings=6,
                               rot=surface_frame(n3)))
    smile = []
    for k in range(7):
        a = (-40 + 80 * k / 6) * DEG
        x = 0.032 * math.sin(a)
        z = 0.228 - 0.016 * math.cos(a)
        p, n = lathe_point(stem_side, z, math.atan2(-1.0, x / 0.16))
        smile.append(p + n * 0.001)
    parts.append(tube('mushroom_smile', ['Ink'], smile, 0.0065, segs=8))
    return finish('token_mushroom', parts)


# --------------------------------------------------------------------------
# token_cactus
# --------------------------------------------------------------------------


def _cactus_sdf(P):
    th = np.arctan2(P[:, 1], P[:, 0])
    z = P[:, 2]
    rho = np.sqrt(P[:, 0] ** 2 + P[:, 1] ** 2)
    col = sd_round_cone(P, (0, 0, 0.35), (0, 0, 0.795), 0.125, 0.113)
    # ribs fade out at the top dome and near the axis (theta undefined there)
    fade = np.clip((0.865 - z) / 0.1, 0, 1) * np.clip((rho - 0.03) / 0.05, 0, 1)
    col = col - 0.012 * np.cos(8 * th) * fade
    d = col
    for (sx, zh, r, ztop) in ((-1, 0.515, 0.059, 0.675), (1, 0.6, 0.053, 0.735)):
        xa = sx * 0.212
        horiz = sd_capsule(P, (sx * 0.09, 0, zh), (xa, 0, zh), r)
        up = sd_capsule(P, (xa, 0, zh), (xa, 0, ztop), r)
        tha = np.arctan2(P[:, 1], P[:, 0] - xa)
        rha = np.sqrt(P[:, 1] ** 2 + (P[:, 0] - xa) ** 2)
        f = (np.clip((z - zh) / 0.05, 0, 1) * np.clip((ztop + r - 0.03 - z) / 0.06, 0, 1)
             * np.clip((rha - 0.02) / 0.03, 0, 1))
        up = up - 0.008 * np.cos(8 * tha) * f
        d = smin(d, np.minimum(horiz, up), 0.045)
    # flat cut well below the soil line (hidden inside the pot)
    return np.maximum(d, 0.3 - z)


def token_cactus():
    parts = []
    pot = fillet([(0.0, 0.0), (0.232, 0.0), (0.292, 0.338), (0.326, 0.344), (0.329, 0.455),
                  (0.281, 0.461), (0.272, 0.36), (0.0, 0.36)],
                 [0, 0.035, 0.012, 0.018, 0.02, 0.015, 0.01, 0], max_seg_deg=16)
    parts.append(lathe('cactus_pot', pot, ['PlayerColor'], segs=48, sharp_angle=50))
    soil = fillet([(0.0, 0.37), (0.274, 0.37), (0.274, 0.392), (0.17, 0.402), (0.0, 0.408)],
                  [0, 0.0, 0.006, 0.02, 0], max_seg_deg=16)
    parts.append(lathe('cactus_soil', soil, ['cactus_Soil'], segs=48, sharp_angle=60))
    sdf = _cactus_sdf
    parts.append(sdf_mesh('cactus_body', sdf, (-0.3, -0.16, 0.2), (0.3, 0.16, 0.93), 0.0072,
                          ['cactus_Green'], target_tris=4200))
    # flower on top
    top = sdf_raycast(sdf, (0, 0, 1.5), (0, 0, -1))
    for k in range(5):
        a = (k * 72 + 90) * DEG
        tilt = 28 * DEG
        dvec = Vector((math.cos(a) * math.cos(tilt), math.sin(a) * math.cos(tilt), math.sin(tilt)))
        tvec = Vector((-math.sin(a), math.cos(a), 0))
        nvec = dvec.cross(tvec)
        R = Matrix((dvec, tvec, nvec)).transposed()
        parts.append(uv_sphere('cactus_petal', ['cactus_Flower'],
                               center=top + dvec * 0.048 + Vector((0, 0, 0.006)),
                               radii=(0.054, 0.034, 0.016), segs=16, rings=8, rot=R))
    parts.append(uv_sphere('cactus_flower_center', ['cactus_FlowerCenter'],
                           center=top + Vector((0, 0, 0.022)), radii=(0.03, 0.03, 0.022),
                           segs=16, rings=8))
    # tiny white spines on the rib ridges of the column
    rng = random.Random(5)
    for k in range(8):
        a = k * 45 * DEG
        for zz in (0.48, 0.59, 0.7):
            z = zz + (0.055 if k % 2 else 0.0) + rng.uniform(-0.01, 0.01)
            if z > 0.83:
                continue
            o = Vector((math.cos(a) * 0.5, math.sin(a) * 0.5, z))
            hit = sdf_raycast(sdf, o, (-math.cos(a), -math.sin(a), 0), tmax=0.6)
            if hit is None or hit.length < 0.05 or (hit - o).length > 0.45:
                continue
            n = sdf_normal(sdf, hit)
            parts.append(uv_sphere('cactus_spine', ['White'], center=hit + n * 0.002,
                                   radii=(0.009,) * 3, segs=7, rings=4))
    return finish('token_cactus', parts)


BUILDERS = [
    ('token_pawn', token_pawn),
    ('token_rocket', token_rocket),
    ('token_crown', token_crown),
    ('token_robot', token_robot),
    ('token_ghost', token_ghost),
    ('token_gem', token_gem),
    ('token_ufo', token_ufo),
    ('token_planet', token_planet),
    ('token_donut', token_donut),
    ('token_icecream', token_icecream),
    ('token_mushroom', token_mushroom),
    ('token_cactus', token_cactus),
]
