"""buildings.glb: `house` and `hotel`.

Blender space: Z up, front (entrance) faces -Y (= +Z in glTF).
Material names are fixed by the game: Walls, Roof (recoloured per district),
Trim, Window (slight glow), Door, Sign (hotel only, emissive).
"""
import math

from mathutils import Matrix, Vector

from rl_common import (DEG, add_bevel, apply_modifiers, arc, assemble, box, convex_hull,
                       extrude_outline, fillet, lathe, rot_to, rounded_box, torus, transform,
                       uv_sphere)

COL = 'buildings'


def _rot_z(obj, deg):
    if deg:
        transform(obj, Matrix.Rotation(deg * DEG, 4, 'Z'))
    return obj


def _window(parts, face_dist, cx, cz, w, h, wall_deg, mullions=True, sill=True):
    """Framed window on a wall.  Built on the front wall (normal -Y at y=-face_dist)
    then rotated about Z by wall_deg (90 = +X wall, 180 = back, -90 = -X wall)."""
    d = face_dist
    objs = [box('win_frame', (w + 0.036, 0.02, h + 0.036), ['Trim'], (cx, -d - 0.004, cz)),
            box('win_pane', (w, 0.02, h), ['Window'], (cx, -d - 0.011, cz))]
    if mullions:
        objs.append(box('win_mull_v', (0.016, 0.012, h), ['Trim'], (cx, -d - 0.024, cz)))
        objs.append(box('win_mull_h', (w, 0.012, 0.016), ['Trim'], (cx, -d - 0.024, cz)))
    if sill:
        objs.append(box('win_sill', (w + 0.06, 0.05, 0.022), ['Trim'],
                        (cx, -d - 0.018, cz - h / 2 - 0.026)))
    for o in objs:
        parts.append(_rot_z(o, wall_deg))


def _arch_outline(w, h, z0, n=10):
    r = w / 2
    zc = z0 + h - r
    pts = [(-r, z0), (r, z0), (r, zc)] + arc((0.0, zc), r, 0, 180, n)[1:] + [(-r, z0)]
    return pts[:-1]


def house():
    parts = []
    W, D = 0.8, 0.8              # wall footprint
    ZE, ZA = 0.6, 0.98           # eave / apex height of the walls
    # plinth
    parts.append(rounded_box('house_plinth', (0.9, 0.9, 0.07), 0.025, ['Trim'], m=1,
                             center=(0, 0, 0.035)))
    # walls: pentagon prism, gable faces front/back
    walls = extrude_outline('house_walls', [(-W / 2, 0.05), (W / 2, 0.05), (W / 2, ZE),
                                            (0.0, ZA), (-W / 2, ZE)],
                            D, ['Walls'], bevel=0.024, segments=3)
    parts.append(walls)
    # roof: chevron slab, overhangs the gables
    slope = (ZA - ZE) / (W / 2)
    t = 0.085
    cosr = math.cos(math.atan(slope))
    z_under = ZA - 0.005
    z_top = z_under + t / cosr
    ex = 0.5
    roof_outline = [(ex, z_under - slope * ex), (ex, z_top - slope * ex), (0.0, z_top),
                    (-ex, z_top - slope * ex), (-ex, z_under - slope * ex), (0.0, z_under)]
    roof = extrude_outline('house_roof', roof_outline, 1.0, ['Roof'], bevel=0.022, segments=3,
                           bevel_angle=30)
    parts.append(roof)
    # chimney on the right slope, towards the back
    cx, cy = 0.235, 0.17
    z_roof = z_top - slope * cx
    parts.append(rounded_box('house_chimney', (0.13, 0.13, 1.115 - (z_roof - 0.12)), 0.018,
                             ['Walls'], m=1, center=(cx, cy, (1.115 + z_roof - 0.12) / 2)))
    parts.append(rounded_box('house_chimney_cap', (0.17, 0.17, 0.045), 0.012, ['Trim'], m=1,
                             center=(cx, cy, 1.1275)))
    # front: arched door with frame, knob and step
    fy = -D / 2
    frame = extrude_outline('house_doorframe', _arch_outline(0.27, 0.355, 0.07), 0.03, ['Trim'],
                            bevel=0.008, segments=2)
    transform(frame, Matrix.Translation((0, fy, 0)))
    parts.append(frame)
    door = extrude_outline('house_door', _arch_outline(0.2, 0.31, 0.07), 0.04, ['Door'],
                           bevel=0.008, segments=2)
    transform(door, Matrix.Translation((0, fy, 0)))
    parts.append(door)
    parts.append(uv_sphere('house_knob', ['Trim'], center=(0.058, fy - 0.026, 0.2),
                           radii=(0.017,) * 3, segs=10, rings=6))
    parts.append(rounded_box('house_step', (0.32, 0.1, 0.045), 0.012, ['Trim'], m=1,
                             center=(0, fy - 0.05, 0.0675)))
    # windows: two small ones flanking the door, one per side wall, one at the back
    for sx in (-1, 1):
        _window(parts, D / 2, sx * 0.255, 0.36, 0.12, 0.14, 0)
    _window(parts, W / 2, 0.0, 0.37, 0.22, 0.2, 90)
    _window(parts, W / 2, 0.0, 0.37, 0.22, 0.2, -90)
    _window(parts, D / 2, 0.0, 0.37, 0.22, 0.2, 180)
    # round attic window in the front gable
    ring_rot = rot_to((0, -1, 0))
    parts.append(torus('house_round_frame', ['Trim'], 0.074, 0.017, segs=24, csegs=6,
                       center=(0, fy - 0.006, 0.745), rot=ring_rot))
    pane = lathe('house_round_pane', [(0.0, -0.012), (0.07, -0.012), (0.07, 0.012),
                                      (0.0, 0.012)], ['Window'], segs=24, sharp_angle=40)
    transform(pane, Matrix.Translation((0, fy - 0.002, 0.745)) @ ring_rot.to_4x4())
    parts.append(pane)
    return assemble('house', parts, COL, origin='bottom')


def _roof_frustum(name, bx, by, tx, ty, z0, z1, bevel=0.022):
    pts = []
    for (hx, hy, z) in ((bx / 2, by / 2, z0), (tx / 2, ty / 2, z1)):
        for sx in (-1, 1):
            for sy in (-1, 1):
                pts.append((sx * hx, sy * hy, z))
    obj = convex_hull(name, pts, ['Roof'], smooth=True)
    obj.data.set_sharp_from_angle(angle=30 * DEG)
    add_bevel(obj, bevel, segments=2, angle=25)
    apply_modifiers(obj)
    return obj


def hotel():
    parts = []
    # plinth + volumes: central tower flanked by two lower wings
    parts.append(rounded_box('hotel_plinth', (2.0, 1.1, 0.08), 0.025, ['Trim'], m=1,
                             center=(0, 0, 0.04)))
    TW, TD, TZ = 0.92, 0.78, 1.64            # tower width, depth, top
    parts.append(rounded_box('hotel_tower', (TW, TD, TZ - 0.06), 0.035, ['Walls'], m=1,
                             center=(0, 0, 0.06 + (TZ - 0.06) / 2)))
    # district-coloured fascia band under the cornice (landmark "crown")
    parts.append(rounded_box('hotel_fascia', (TW + 0.03, TD + 0.03, 0.13), 0.02, ['Roof'], m=1,
                             center=(0, 0, TZ - 0.075)))
    WW, WD, WZ = 0.5, 0.7, 1.06               # wing width, depth, top
    for sx in (-1, 1):
        wx = sx * (TW / 2 + WW / 2 - 0.02)
        parts.append(rounded_box('hotel_wing', (WW, WD, WZ - 0.06), 0.035, ['Walls'], m=1,
                                 center=(wx, 0, 0.06 + (WZ - 0.06) / 2)))
        parts.append(rounded_box('hotel_wing_fascia', (WW + 0.03, WD + 0.03, 0.1), 0.02,
                                 ['Roof'], m=1, center=(wx, 0, WZ - 0.06)))
        parts.append(rounded_box('hotel_wing_cornice', (WW + 0.05, WD + 0.06, 0.045), 0.012,
                                 ['Trim'], m=1, center=(wx, 0, WZ)))
        r = _roof_frustum('hotel_wing_roof', WW + 0.02, WD + 0.04, WW - 0.2, WD - 0.24,
                          WZ + 0.015, WZ + 0.17)
        transform(r, Matrix.Translation((wx, 0, 0)))
        parts.append(r)
    parts.append(rounded_box('hotel_cornice', (TW + 0.07, TD + 0.07, 0.05), 0.014, ['Trim'], m=1,
                             center=(0, 0, TZ)))
    parts.append(_roof_frustum('hotel_roof', TW + 0.06, TD + 0.06, TW - 0.36, TD - 0.34,
                               TZ + 0.02, TZ + 0.3))
    # windows (pane + one sill bar per row)
    fy = TD / 2
    rows_t = [0.6, 0.86, 1.12, 1.36]
    cols_t = [-0.29, 0.0, 0.29]
    for wall in (0, 180):
        for z in rows_t:
            for x in cols_t:
                parts.append(_rot_z(box('h_win', (0.15, 0.02, 0.17), ['Window'],
                                        (x, -fy - 0.006, z)), wall))
            parts.append(_rot_z(box('h_sill', (0.8, 0.04, 0.022), ['Trim'],
                                    (0, -fy - 0.014, z - 0.1)), wall))
    # tower sides above the wings
    for wall in (90, -90):
        for z in (1.26, 1.44):
            for y in (-0.18, 0.18):
                parts.append(_rot_z(box('h_win', (0.15, 0.02, 0.16), ['Window'],
                                        (y, -TW / 2 - 0.006, z)), wall))
            parts.append(_rot_z(box('h_sill', (0.6, 0.04, 0.022), ['Trim'],
                                    (0, -TW / 2 - 0.014, z - 0.095)), wall))
    # wings: front / back / outer side
    for sx in (-1, 1):
        wx = sx * (TW / 2 + WW / 2 - 0.02)
        for wall in (0, 180):
            for z in (0.48, 0.78):
                for dx in (-0.11, 0.11):
                    xx = (wx + dx) * (1 if wall == 0 else -1)
                    parts.append(_rot_z(box('h_win', (0.14, 0.02, 0.17), ['Window'],
                                            (xx, -WD / 2 - 0.006, z)), wall))
                parts.append(_rot_z(box('h_sill', (0.4, 0.04, 0.022), ['Trim'],
                                        (wx * (1 if wall == 0 else -1), -WD / 2 - 0.014,
                                         z - 0.1)), wall))
        wall = 90 if sx > 0 else -90
        xo = TW / 2 + WW - 0.02
        for z in (0.48, 0.78):
            parts.append(_rot_z(box('h_win', (0.3, 0.02, 0.17), ['Window'],
                                    (0, -xo - 0.006, z)), wall))
            parts.append(_rot_z(box('h_sill', (0.36, 0.04, 0.022), ['Trim'],
                                    (0, -xo - 0.014, z - 0.1)), wall))
    # entrance: double door, frame, canopy in the district colour
    parts.append(box('h_doorframe', (0.34, 0.02, 0.36), ['Trim'], (0, -fy - 0.004, 0.24)))
    parts.append(box('h_door', (0.28, 0.03, 0.32), ['Door'], (0, -fy - 0.01, 0.22)))
    parts.append(box('h_door_split', (0.012, 0.034, 0.3), ['Trim'], (0, -fy - 0.012, 0.22)))
    # canopy ends exactly at the plinth front (y = -0.55) so the footprint stays 2.0 x 1.1
    cd = 0.55 - fy
    parts.append(rounded_box('h_canopy', (0.5, cd, 0.05), 0.02, ['Roof'], m=1,
                             center=(0, -fy - cd / 2 + 0.002, 0.445)))
    for sx in (-1, 1):
        parts.append(box('h_post', (0.026, 0.026, 0.37), ['Trim'],
                         (sx * 0.22, -0.55 + 0.03, 0.25)))
    parts.append(box('h_step', (0.56, cd - 0.02, 0.035), ['Trim'],
                     (0, -fy - (cd - 0.02) / 2, 0.0975)))
    # rooftop sign: dark wooden board with a glowing "H" on both faces
    sz = TZ + 0.3
    parts.append(rounded_box('h_sign_board', (0.34, 0.06, 0.28), 0.03, ['Door'], m=1,
                             center=(0, 0, sz + 0.16)))
    parts.append(rounded_box('h_sign_rim', (0.37, 0.05, 0.31), 0.03, ['Trim'], m=1,
                             center=(0, 0, sz + 0.16)))
    for side in (-1, 1):
        y = side * 0.036
        for x in (-0.065, 0.065):
            parts.append(box('h_sign_v', (0.042, 0.02, 0.19), ['Sign'], (x, y, sz + 0.16)))
        parts.append(box('h_sign_h', (0.09, 0.02, 0.04), ['Sign'], (0, y, sz + 0.16)))
    for sx in (-1, 1):
        parts.append(box('h_sign_leg', (0.03, 0.03, 0.06), ['Trim'], (sx * 0.12, 0, sz + 0.005)))
    return assemble('hotel', parts, COL, origin='bottom')


BUILDERS = [('house', house), ('hotel', hotel)]
