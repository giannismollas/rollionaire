"""Shared helpers for the Rollionaire 3D asset pack (Blender 5.x, headless).

Everything here is deterministic: no global randomness, every random draw
comes from a seeded generator owned by the caller.

Conventions (Blender space): Z up, front of an asset faces -Y.
The glTF exporter maps Blender (x, y, z) -> glTF (x, z, -y).
"""
import math
import warnings

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector

TAU = math.tau
DEG = math.pi / 180.0

# --------------------------------------------------------------------------
# Colour / materials
# --------------------------------------------------------------------------


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_linear(h):
    """'#RRGGBB' (sRGB) -> linear RGB tuple, which is what Blender sockets expect."""
    h = h.lstrip('#')
    return tuple(srgb_to_linear(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


# Every material in the pack. Shared names are reused across GLBs on purpose:
# the game looks some of them up by name (PlayerColor, Roof, ...).
MATERIALS = {
    # ---- shared -----------------------------------------------------------
    'PlayerColor': dict(color='#EDEDED', roughness=0.36, coat=0.3, coat_roughness=0.12),
    'Gold': dict(color='#F2BE4E', metallic=1.0, roughness=0.26),
    'Chrome': dict(color='#E4E7EE', metallic=1.0, roughness=0.18),
    'Glass': dict(color='#E2F3FF', roughness=0.04, transmission=1.0, ior=1.45),
    'Ink': dict(color='#16161D', roughness=0.5),
    'White': dict(color='#F4F2EE', roughness=0.4),
    'Emissive': dict(color='#FFC93C', roughness=0.4, emission='#FFC23A', strength=2.2),
    # ---- token specific ---------------------------------------------------
    'rocket_Fins': dict(color='#2F3452', roughness=0.34, coat=0.4, coat_roughness=0.1),
    'crown_Gem': dict(color='#E3264E', roughness=0.12, coat=0.8, coat_roughness=0.05),
    'robot_Visor': dict(color='#1A1D2B', roughness=0.14, coat=1.0, coat_roughness=0.04),
    'ghost_Blush': dict(color='#FF8FAE', roughness=0.5),
    'ufo_Alien': dict(color='#8BE36F', roughness=0.4, coat=0.3),
    'ufo_Beam': dict(color='#C9F6FF', roughness=0.08, transmission=1.0, ior=1.25,
                     emission='#8FE7FF', strength=0.6),
    'donut_Dough': dict(color='#D48A45', roughness=0.6),
    'donut_Band': dict(color='#F2C88A', roughness=0.65),
    'donut_SprinkleA': dict(color='#FFD54F', roughness=0.35),
    'donut_SprinkleB': dict(color='#6FD3FF', roughness=0.35),
    'donut_SprinkleC': dict(color='#FF6FA8', roughness=0.35),
    'icecream_Cone': dict(color='#E0A35C', roughness=0.55),
    'icecream_Cherry': dict(color='#D91A3C', roughness=0.14, coat=0.7, coat_roughness=0.05),
    'icecream_Stem': dict(color='#6E7F2F', roughness=0.5),
    'mushroom_Stem': dict(color='#FBEEDB', roughness=0.45),
    'mushroom_Gills': dict(color='#EBD2AE', roughness=0.6),
    'mushroom_Blush': dict(color='#FF9DB4', roughness=0.5),
    'cactus_Green': dict(color='#5CBD68', roughness=0.42, coat=0.2),
    'cactus_Soil': dict(color='#6B4733', roughness=0.85),
    'cactus_Flower': dict(color='#FF7FAE', roughness=0.4),
    'cactus_FlowerCenter': dict(color='#FFD34E', roughness=0.4),
    # ---- token specific, expansion set (appended; never edit the ones above) --
    'piggy_Blush': dict(color='#FF8FAE', roughness=0.5),
    'burger_Bun': dict(color='#E7A75A', roughness=0.5, coat=0.15, coat_roughness=0.2),
    'burger_Patty': dict(color='#7A4128', roughness=0.62),
    'burger_Cheese': dict(color='#FFC233', roughness=0.35, coat=0.3, coat_roughness=0.1),
    'burger_Lettuce': dict(color='#6FCB5C', roughness=0.45),
    'burger_Pick': dict(color='#E9C89A', roughness=0.55),
    'gamepad_Red': dict(color='#F0444F', roughness=0.25, coat=0.6, coat_roughness=0.05),
    'gamepad_Yellow': dict(color='#FFC928', roughness=0.25, coat=0.6, coat_roughness=0.05),
    'gamepad_Green': dict(color='#37C46B', roughness=0.25, coat=0.6, coat_roughness=0.05),
    'gamepad_Blue': dict(color='#3D8BFF', roughness=0.25, coat=0.6, coat_roughness=0.05),
    'balloon_Basket': dict(color='#C98E52', roughness=0.6),
    'balloon_Rope': dict(color='#7A5236', roughness=0.6),
    'lighthouse_Rock': dict(color='#9A9AB0', roughness=0.6),
    'octopus_Blush': dict(color='#FF8FAE', roughness=0.5),
    # ---- buildings --------------------------------------------------------
    'Walls': dict(color='#FFF3E2', roughness=0.55),
    'Roof': dict(color='#FF7EC8', roughness=0.4, coat=0.2, coat_roughness=0.15),
    'Trim': dict(color='#FFFFFF', roughness=0.45),
    'Window': dict(color='#A7DCFF', roughness=0.12, emission='#C2E8FF', strength=0.35),
    'Door': dict(color='#8C5A3C', roughness=0.5),
    'Sign': dict(color='#FFE27A', roughness=0.4, emission='#FFD95E', strength=3.0),
    # ---- dice -------------------------------------------------------------
    'Body': dict(color='#F7F5F0', roughness=0.28, coat=0.4, coat_roughness=0.08),
    'Pips': dict(color='#1A1A22', roughness=0.45),
    # ---- props ------------------------------------------------------------
    'Foliage': dict(color='#59C27A', roughness=0.55),
    'Trunk': dict(color='#8A5A3B', roughness=0.6),
    'Rock': dict(color='#9A9AB0', roughness=0.6),
    'Cloud': dict(color='#FFFFFF', roughness=0.9),
}


def get_material(name):
    """Return the material `name`, creating it from MATERIALS on first use."""
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    spec = MATERIALS[name]
    mat = bpy.data.materials.new(name)
    with warnings.catch_warnings():
        warnings.simplefilter('ignore')
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf is None:
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        nt.links.new(bsdf.outputs[0], out.inputs['Surface'])
    col = hex_linear(spec['color'])
    bsdf.inputs['Base Color'].default_value = (*col, 1.0)
    bsdf.inputs['Metallic'].default_value = spec.get('metallic', 0.0)
    bsdf.inputs['Roughness'].default_value = spec.get('roughness', 0.4)
    if 'coat' in spec:
        bsdf.inputs['Coat Weight'].default_value = spec['coat']
        bsdf.inputs['Coat Roughness'].default_value = spec.get('coat_roughness', 0.1)
    if 'transmission' in spec:
        bsdf.inputs['Transmission Weight'].default_value = spec['transmission']
    if 'ior' in spec:
        bsdf.inputs['IOR'].default_value = spec['ior']
    if 'emission' in spec:
        bsdf.inputs['Emission Color'].default_value = (*hex_linear(spec['emission']), 1.0)
        bsdf.inputs['Emission Strength'].default_value = spec.get('strength', 1.0)
    mat.diffuse_color = (*col, 1.0)
    mat.metallic = spec.get('metallic', 0.0)
    mat.roughness = spec.get('roughness', 0.4)
    return mat


def set_base_color(name, hex_or_rgb):
    """Recolour a material (used only for previews, never before export)."""
    mat = get_material(name)
    rgb = hex_linear(hex_or_rgb) if isinstance(hex_or_rgb, str) else hex_or_rgb
    bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*rgb, 1.0)
    mat.diffuse_color = (*rgb, 1.0)


# --------------------------------------------------------------------------
# Scene / collections
# --------------------------------------------------------------------------


def reset_scene():
    """Start from an empty file (no default cube/camera/light)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.curves, bpy.data.cameras,
                  bpy.data.lights, bpy.data.images):
        for item in list(block):
            block.remove(item)


def collection(name):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


WORK = '_work'


def link(obj, col_name=WORK):
    collection(col_name).objects.link(obj)
    return obj


# --------------------------------------------------------------------------
# Mesh object creation
# --------------------------------------------------------------------------


def mesh_object(name, verts, faces, materials, face_mats=None, smooth=True,
                sharp_angle=None, normals=None):
    """Create an object from raw vertex / face lists.

    materials  : list of material names (slot order)
    face_mats  : optional per-face slot index
    smooth     : smooth shading for all faces (False -> flat facets)
    sharp_angle: mark edges sharper than this (degrees) as sharp
    normals    : optional per-vertex custom normals (analytic shading)
    """
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in verts], [],
                   [tuple(int(i) for i in f) for f in faces])
    me.validate(clean_customdata=False)
    for mname in materials:
        me.materials.append(get_material(mname))
    if face_mats is not None:
        fm = np.asarray(face_mats, dtype=np.int32)
        assert len(fm) == len(me.polygons), (name, len(fm), len(me.polygons))
        me.polygons.foreach_set('material_index', fm)
    if smooth:
        me.shade_smooth()
    else:
        me.polygons.foreach_set('use_smooth', np.zeros(len(me.polygons), dtype=bool))
    if sharp_angle is not None and smooth:
        me.set_sharp_from_angle(angle=sharp_angle * DEG)
    if normals is not None:
        me.normals_split_custom_set_from_vertices([tuple(n) for n in normals])
    me.update()
    obj = bpy.data.objects.new(name, me)
    link(obj)
    return obj


def apply_modifiers(obj):
    """Bake the modifier stack into the mesh (works headless, no operators)."""
    if not obj.modifiers:
        return obj
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    ev = obj.evaluated_get(dg)
    new = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    old = obj.data
    obj.modifiers.clear()
    obj.data = new
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return obj


def transform(obj, mat):
    """Apply a 4x4 matrix directly to mesh data (keeps identity object transform)."""
    apply_modifiers(obj)
    obj.data.transform(mat)
    if mat.determinant() < 0:
        obj.data.flip_normals()
    obj.data.update()
    return obj


def signed_volume(obj):
    me = obj.data
    me.calc_loop_triangles()
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    tri = np.empty(len(me.loop_triangles) * 3, dtype=np.int64)
    me.loop_triangles.foreach_get('vertices', tri)
    tri = tri.reshape(-1, 3)
    a, b, c = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
    return float(np.einsum('ij,ij->i', a, np.cross(b, c)).sum() / 6.0)


def ensure_outward(obj):
    """Flip a closed mesh whose faces point inwards (negative signed volume)."""
    if signed_volume(obj) < 0:
        obj.data.flip_normals()
        obj.data.update()
    return obj


def tri_count(obj):
    me = obj.data
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def add_bevel(obj, width, segments=3, angle=40.0, harden=True, profile=0.5):
    mod = obj.modifiers.new('Bevel', 'BEVEL')
    mod.width = width
    mod.segments = segments
    mod.limit_method = 'ANGLE'
    mod.angle_limit = angle * DEG
    mod.profile = profile
    mod.use_clamp_overlap = True
    mod.harden_normals = harden
    return mod


def add_weighted_normals(obj, weight=50):
    mod = obj.modifiers.new('WeightedNormal', 'WEIGHTED_NORMAL')
    mod.mode = 'FACE_AREA'
    mod.weight = weight
    mod.keep_sharp = True
    return mod


def decimate(obj, target_tris):
    """Collapse-decimate to roughly target_tris triangles (no-op if already below)."""
    n = tri_count(obj)
    if n <= target_tris:
        return obj
    mod = obj.modifiers.new('Decimate', 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = target_tris / n
    mod.use_collapse_triangulate = True
    apply_modifiers(obj)
    return obj


# --------------------------------------------------------------------------
# 2D profile utilities (lathe profiles are lists of (r, z))
# --------------------------------------------------------------------------


def fillet(points, radii, max_seg_deg=10.0):
    """Round the corners of an open 2D polyline.

    radii[i] > 0 replaces vertex i (never the end points) with a tangent arc.
    """
    pts = [np.asarray(p, dtype=float) for p in points]
    n = len(pts)
    if np.isscalar(radii):
        radii = [radii] * n
    out = []
    for i in range(n):
        p = pts[i]
        r = radii[i] if 0 < i < n - 1 else 0.0
        if r <= 0:
            out.append((p[0], p[1]))
            continue
        a, b = pts[i - 1], pts[i + 1]
        u = a - p
        lu = np.linalg.norm(u)
        v = b - p
        lv = np.linalg.norm(v)
        u, v = u / lu, v / lv
        ang = math.acos(float(np.clip(u @ v, -1.0, 1.0)))
        if ang < 1e-4 or ang > math.pi - 1e-4:
            out.append((p[0], p[1]))
            continue
        t = r / math.tan(ang / 2)
        tu = lu * (0.5 if (i - 1 > 0 and radii[i - 1] > 0) else 0.98)
        tv = lv * (0.5 if (i + 1 < n - 1 and radii[i + 1] > 0) else 0.98)
        t = min(t, tu, tv)
        reff = t * math.tan(ang / 2)
        t1 = p + u * t
        t2 = p + v * t
        bis = u + v
        bis /= np.linalg.norm(bis)
        c = p + bis * (reff / math.sin(ang / 2))
        a1 = math.atan2(t1[1] - c[1], t1[0] - c[0])
        a2 = math.atan2(t2[1] - c[1], t2[0] - c[0])
        d = (a2 - a1 + math.pi) % TAU - math.pi
        nseg = max(2, int(math.ceil(abs(d) / (max_seg_deg * DEG))))
        for k in range(nseg + 1):
            ak = a1 + d * k / nseg
            out.append((c[0] + reff * math.cos(ak), c[1] + reff * math.sin(ak)))
    return out


def arc(center, radius, a0, a1, n):
    """Points on a circular arc from angle a0 to a1 (degrees), n segments."""
    cx, cy = center
    return [(cx + radius * math.cos((a0 + (a1 - a0) * k / n) * DEG),
             cy + radius * math.sin((a0 + (a1 - a0) * k / n) * DEG)) for k in range(n + 1)]


def catmull_rom(points, samples=8):
    """Smooth open curve through points (centripetal-ish, uniform parameter)."""
    pts = [np.asarray(p, dtype=float) for p in points]
    ext = [2 * pts[0] - pts[1]] + pts + [2 * pts[-1] - pts[-2]]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for s in range(samples):
            t = s / samples
            t2, t3 = t * t, t * t * t
            q = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                       + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
            out.append((q[0], q[1]))
    out.append((pts[-1][0], pts[-1][1]))
    return out


def dedupe(points, eps=1e-6):
    out = []
    for p in points:
        if not out or abs(out[-1][0] - p[0]) > eps or abs(out[-1][1] - p[1]) > eps:
            out.append((float(p[0]), float(p[1])))
    return out


# --------------------------------------------------------------------------
# Parametric meshes
# --------------------------------------------------------------------------


def lathe(name, profile, materials, segs=48, seg_mats=None, radial_fn=None,
          sharp_angle=45.0, phase=0.0, smooth=True, closed=False):
    """Revolve a (r, z) profile around Z.

    The profile runs so that the solid is on its left (e.g. bottom-axis ->
    outside wall upwards -> top-axis).  Points with r == 0 become poles.
    closed     : profile is a loop that never touches the axis (rings, tori)
    seg_mats   : material slot per profile segment (len(profile) - 1, +1 if closed)
    radial_fn  : f(r, z, theta) -> r' to sculpt non-round shapes
    """
    profile = dedupe(profile)
    if closed:
        if abs(profile[0][0] - profile[-1][0]) < 1e-7 and abs(profile[0][1] - profile[-1][1]) < 1e-7:
            profile = profile[:-1]
        profile = profile + [profile[0]]
    verts, faces, fmats, rings = [], [], [], []
    npts = len(profile) - 1 if closed else len(profile)
    for (r, z) in profile[:npts]:
        if r <= 1e-7:
            rings.append([len(verts)])
            verts.append((0.0, 0.0, z))
            continue
        ring = []
        for s in range(segs):
            th = phase + TAU * s / segs
            rr = radial_fn(r, z, th) if radial_fn else r
            ring.append(len(verts))
            verts.append((rr * math.cos(th), rr * math.sin(th), z))
        rings.append(ring)
    if closed:
        rings.append(rings[0])
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        mi = seg_mats[k] if seg_mats is not None else 0
        if len(a) == 1 and len(b) == 1:
            continue
        if len(a) == 1:
            for s in range(segs):
                faces.append((a[0], b[(s + 1) % segs], b[s]))
                fmats.append(mi)
        elif len(b) == 1:
            for s in range(segs):
                faces.append((a[s], a[(s + 1) % segs], b[0]))
                fmats.append(mi)
        else:
            for s in range(segs):
                faces.append((a[s], a[(s + 1) % segs], b[(s + 1) % segs], b[s]))
                fmats.append(mi)
    return mesh_object(name, verts, faces, materials, face_mats=fmats, smooth=smooth,
                       sharp_angle=sharp_angle)


def rounded_box(name, size, radius, materials, m=3, center=(0, 0, 0), flat_div=1,
                deform=None):
    """Box with exactly circular rounded edges/corners and analytic normals.

    deform: optional f(points(N,3), normals(N,3)) -> (points, normals) applied
            in local box space (before centering), e.g. a taper.
    """
    h = np.asarray(size, dtype=float) / 2.0
    r = float(min(radius, h.min()))

    def knots(hh):
        inner = hh - r
        fill = [r * math.tan(45.0 * DEG * k / m) for k in range(m + 1)]
        neg = [-(inner + f) for f in reversed(fill)]
        pos = [inner + f for f in fill]
        if inner <= 1e-7:
            return neg[:-1] + pos
        mid = list(np.linspace(-inner, inner, flat_div + 1)[1:-1]) if flat_div > 1 else []
        return neg + mid + pos

    ks = [knots(h[0]), knots(h[1]), knots(h[2])]
    index = {}
    verts = []
    faces = []

    def vid(p):
        key = (round(p[0], 6), round(p[1], 6), round(p[2], 6))
        if key not in index:
            index[key] = len(verts)
            verts.append(p)
        return index[key]

    # (fixed axis, sign, u axis, v axis) such that u x v = outward normal
    face_defs = [(0, 1, 1, 2), (0, -1, 2, 1), (1, 1, 2, 0), (1, -1, 0, 2), (2, 1, 0, 1), (2, -1, 1, 0)]
    for ax, sg, ua, va in face_defs:
        ku, kv = ks[ua], ks[va]
        for i in range(len(ku) - 1):
            for j in range(len(kv) - 1):
                quad = []
                for (ii, jj) in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                    p = [0.0, 0.0, 0.0]
                    p[ax] = sg * h[ax]
                    p[ua] = ku[ii]
                    p[va] = kv[jj]
                    quad.append(vid(tuple(p)))
                faces.append(quad)
    P = np.array(verts)
    inner = np.clip(P, -(h - r), (h - r))
    d = P - inner
    N = d / np.linalg.norm(d, axis=1)[:, None]
    P = inner + N * r
    if deform is not None:
        P, N = deform(P, N)
    P = P + np.asarray(center, dtype=float)
    return mesh_object(name, P, faces, materials, normals=N)


def box(name, size, materials, center=(0, 0, 0)):
    """Plain hard-edged box (12 triangles) for small trim / window details."""
    hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
    cx, cy, cz = center
    v = [(cx + x, cy + y, cz + z) for (x, y, z) in
         ((-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
          (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz))]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return ensure_outward(mesh_object(name, v, f, materials, smooth=False))


def uv_sphere(name, materials, center=(0, 0, 0), radii=(1, 1, 1), segs=24, rings=12,
              rot=None):
    """Ellipsoid with analytic normals; rot = 3x3 Matrix applied about center."""
    faces = []
    rx, ry, rz = radii
    verts, normals = [], []
    verts.append((0, 0, -rz))
    normals.append((0, 0, -1))
    for i in range(1, rings):
        ph = math.pi * i / rings
        for s in range(segs):
            th = TAU * s / segs
            x, y, z = math.sin(ph) * math.cos(th), math.sin(ph) * math.sin(th), -math.cos(ph)
            verts.append((rx * x, ry * y, rz * z))
            normals.append((x / rx, y / ry, z / rz))
    verts.append((0, 0, rz))
    normals.append((0, 0, 1))
    top = len(verts) - 1

    def ring(i, s):
        return 1 + (i - 1) * segs + (s % segs)

    for s in range(segs):
        faces.append((0, ring(1, s + 1), ring(1, s)))
    for i in range(1, rings - 1):
        for s in range(segs):
            faces.append((ring(i, s), ring(i, s + 1), ring(i + 1, s + 1), ring(i + 1, s)))
    for s in range(segs):
        faces.append((ring(rings - 1, s), ring(rings - 1, s + 1), top))
    P = np.array(verts, dtype=float)
    N = np.array(normals, dtype=float)
    N /= np.linalg.norm(N, axis=1)[:, None]
    if rot is not None:
        R = np.array(rot)
        P = P @ R.T
        N = N @ R.T
    P = P + np.asarray(center, dtype=float)
    return mesh_object(name, P, faces, materials, normals=N)


def torus(name, materials, R, r, segs=48, csegs=16, center=(0, 0, 0), rot=None, rz=None):
    """Torus around local Z. rz optionally squashes the tube vertically."""
    rz = r if rz is None else rz
    verts, normals, faces = [], [], []
    for i in range(segs):
        th = TAU * i / segs
        ct, st = math.cos(th), math.sin(th)
        for j in range(csegs):
            ph = TAU * j / csegs
            cp, sp = math.cos(ph), math.sin(ph)
            verts.append(((R + r * cp) * ct, (R + r * cp) * st, rz * sp))
            n = Vector((cp * ct / r, cp * st / r, sp / rz)).normalized()
            normals.append(tuple(n))
    for i in range(segs):
        for j in range(csegs):
            a = i * csegs + j
            b = ((i + 1) % segs) * csegs + j
            c = ((i + 1) % segs) * csegs + (j + 1) % csegs
            d = i * csegs + (j + 1) % csegs
            faces.append((a, b, c, d))
    P = np.array(verts)
    N = np.array(normals)
    if rot is not None:
        Rm = np.array(rot)
        P = P @ Rm.T
        N = N @ Rm.T
    P = P + np.asarray(center, dtype=float)
    return mesh_object(name, P, faces, materials, normals=N)


def capsule(name, materials, a, b, radius, segs=16, rings=6, radius_b=None):
    """Capsule (or round-cone if radius_b given) between points a and b."""
    a, b = Vector(a), Vector(b)
    rb = radius if radius_b is None else radius_b
    L = (b - a).length
    prof = arc((0, 0), radius, -90, 0, rings) + arc((0, L), rb, 0, 90, rings)
    obj = lathe(name, [(0.0, -radius)] + prof[1:-1] + [(0.0, L + rb)], materials, segs=segs,
                sharp_angle=None)
    q = Vector((0, 0, 1)).rotation_difference((b - a).normalized())
    transform(obj, Matrix.Translation(a) @ q.to_matrix().to_4x4())
    return obj


def tube(name, materials, points, radius, segs=10, radii=None, caps=True):
    """Swept circular tube along a polyline (parallel-transport frames),
    with rounded end caps."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    rr = radii if radii is not None else [radius] * n
    T = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        T.append(t.normalized())
    ref = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
    Ncur = (ref - T[0] * ref.dot(T[0])).normalized()
    rings = []  # (center, N, B, radius); ring order is CCW around the tangent
    for i in range(n):
        if i > 0:
            Ncur = (Ncur - T[i] * Ncur.dot(T[i])).normalized()
        B = T[i].cross(Ncur)
        rings.append((pts[i], Ncur.copy(), B, rr[i]))
    if caps:
        c0, N0, B0, r0 = rings[0]
        c1, N1, B1, r1 = rings[-1]
        head = [(c0 - T[0] * r0 * math.sin(a), N0, B0, r0 * math.cos(a)) for a in (1.2, 0.8, 0.4)]
        tail = [(c1 + T[-1] * r1 * math.sin(a), N1, B1, r1 * math.cos(a)) for a in (0.4, 0.8, 1.2)]
        rings = head + rings + tail
    verts, faces = [], []
    for (c, N, B, r) in rings:
        for s in range(segs):
            a = TAU * s / segs
            verts.append(tuple(c + (N * math.cos(a) + B * math.sin(a)) * r))
    nr = len(rings)
    for i in range(nr - 1):
        for s in range(segs):
            a, b = i * segs + s, i * segs + (s + 1) % segs
            faces.append((a, b, b + segs, a + segs))
    if caps:
        p0 = len(verts)
        verts.append(tuple(pts[0] - T[0] * rr[0]))
        p1 = len(verts)
        verts.append(tuple(pts[-1] + T[-1] * rr[-1]))
        base = (nr - 1) * segs
        for s in range(segs):
            faces.append((p0, (s + 1) % segs, s))
            faces.append((base + s, base + (s + 1) % segs, p1))
    return mesh_object(name, verts, faces, materials, smooth=True)


def extrude_outline(name, outline, thickness, materials, bevel=0.0, segments=3,
                    bevel_angle=40.0):
    """Extrude a CCW 2D outline (x, z) symmetrically along Y; optional rounded rim.

    Faces are written explicitly in a fixed order (bmesh extrude ops emit faces
    in a run-dependent order, which made rebuilds non byte-identical)."""
    n = len(outline)
    h = thickness / 2.0
    verts = [(x, -h, z) for (x, z) in outline] + [(x, h, z) for (x, z) in outline]
    faces = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, n + i, n + j, j))
    obj = ensure_outward(mesh_object(name, verts, faces, materials, smooth=True,
                                     sharp_angle=bevel_angle))
    if bevel > 0:
        add_bevel(obj, bevel, segments=segments, angle=bevel_angle)
        apply_modifiers(obj)
    return obj


def canonical(verts, faces):
    """Deterministic vertex / face order (sorted by position), winding preserved.

    bmesh operators may emit elements in a run-dependent order; feeding their
    output through this keeps rebuilds byte-identical."""
    V = np.asarray(verts, dtype=float)
    order = sorted(range(len(V)), key=lambda i: tuple(np.round(V[i], 6)))
    remap = {old: new for new, old in enumerate(order)}
    out_faces = []
    for f in faces:
        f = [remap[i] for i in f]
        k = f.index(min(f))
        out_faces.append(tuple(f[k:] + f[:k]))
    out_faces.sort()
    return [tuple(V[i]) for i in order], out_faces


def bm_to_lists(bm):
    verts = [tuple(v.co) for v in bm.verts]
    bm.verts.index_update()
    faces = [[v.index for v in f.verts] for f in bm.faces]
    return verts, faces


def convex_hull(name, points, materials, smooth=False, merge_angle=0.5):
    """Convex hull with coplanar triangles dissolved into clean facets."""
    bm = bmesh.new()
    for p in points:
        bm.verts.new(tuple(p))
    res = bmesh.ops.convex_hull(bm, input=bm.verts[:])
    for g in res.get('geom_interior', []) + res.get('geom_unused', []):
        if isinstance(g, bmesh.types.BMVert) and g.is_valid and not g.link_faces:
            bm.verts.remove(g)
    bmesh.ops.dissolve_limit(bm, angle_limit=merge_angle * DEG, verts=bm.verts[:],
                             edges=bm.edges[:])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    verts, faces = canonical(*bm_to_lists(bm))
    bm.free()
    return ensure_outward(mesh_object(name, verts, faces, materials, smooth=smooth))


def rot_to(direction, up_hint=None):
    """3x3 rotation taking +Z to `direction` (stable, no roll surprises)."""
    d = Vector(direction).normalized()
    return Vector((0, 0, 1)).rotation_difference(d).to_matrix()


# --------------------------------------------------------------------------
# Signed distance fields + surface nets mesher (numpy, vectorised)
# --------------------------------------------------------------------------


def _v(p):
    return np.asarray(p, dtype=float)


def sd_sphere(P, c, r):
    return np.linalg.norm(P - _v(c), axis=1) - r


def sd_ellipsoid(P, c, radii):
    radii = _v(radii)
    q = (P - _v(c)) / radii
    k0 = np.linalg.norm(q, axis=1)
    k1 = np.linalg.norm(q / radii, axis=1)
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-9)


def sd_capsule(P, a, b, r):
    a, b = _v(a), _v(b)
    pa = P - a
    ba = b - a
    h = np.clip((pa @ ba) / (ba @ ba), 0.0, 1.0)
    return np.linalg.norm(pa - h[:, None] * ba, axis=1) - r


def sd_round_cone(P, a, b, r1, r2):
    """Inigo Quilez' round cone between spheres (a, r1) and (b, r2)."""
    a, b = _v(a), _v(b)
    ba = b - a
    l2 = ba @ ba
    rr = r1 - r2
    a2 = l2 - rr * rr
    il2 = 1.0 / l2
    pa = P - a
    y = pa @ ba
    z = y - l2
    xv = pa * l2 - np.outer(y, ba)
    x2 = (xv * xv).sum(1)
    y2 = y * y * l2
    z2 = z * z * l2
    k = np.sign(rr) * rr * rr * x2
    out = np.empty(len(P))
    m1 = np.sign(z) * a2 * z2 > k
    m2 = (~m1) & (np.sign(y) * a2 * y2 < k)
    m3 = ~(m1 | m2)
    out[m1] = np.sqrt(x2[m1] + z2[m1]) * il2 - r2
    out[m2] = np.sqrt(x2[m2] + y2[m2]) * il2 - r1
    out[m3] = (np.sqrt(x2[m3] * a2 * il2) + y[m3] * rr) * il2 - r1
    return out


def sd_torus(P, c, R, r):
    q = P - _v(c)
    xy = np.linalg.norm(q[:, :2], axis=1) - R
    return np.sqrt(xy * xy + q[:, 2] ** 2) - r


def sd_box(P, c, half, rad=0.0):
    q = np.abs(P - _v(c)) - (_v(half) - rad)
    return np.linalg.norm(np.maximum(q, 0.0), axis=1) + np.minimum(q.max(1), 0.0) - rad


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0.0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    return -smin(-a, -b, k)


def sdf_grad(sdf, P, eps):
    g = np.empty_like(P)
    for i in range(3):
        d = np.zeros(3)
        d[i] = eps
        g[:, i] = (sdf(P + d) - sdf(P - d)) / (2 * eps)
    return g


def surface_nets(sdf, bmin, bmax, h, project=4):
    """Polygonise sdf(P)->d on a regular grid (naive surface nets, quads).

    Vertices are afterwards projected onto the iso-surface with a few
    Newton steps, so the result is accurate and smooth.
    """
    bmin = _v(bmin) - 2.5 * h
    bmax = _v(bmax) + 2.5 * h
    n = (np.ceil((bmax - bmin) / h)).astype(int) + 1
    axes = [bmin[i] + h * np.arange(n[i]) for i in range(3)]
    G = np.stack(np.meshgrid(*axes, indexing='ij'), -1).reshape(-1, 3)
    D = sdf(G).reshape(n)
    S = D < 0.0
    corners = [S[:-1, :-1, :-1], S[1:, :-1, :-1], S[:-1, 1:, :-1], S[1:, 1:, :-1],
               S[:-1, :-1, 1:], S[1:, :-1, 1:], S[:-1, 1:, 1:], S[1:, 1:, 1:]]
    anyin = corners[0].copy()
    allin = corners[0].copy()
    for c in corners[1:]:
        anyin |= c
        allin &= c
    idx = np.argwhere(anyin & ~allin)
    M = len(idx)
    offs = np.array([(0, 0, 0), (1, 0, 0), (0, 1, 0), (1, 1, 0),
                     (0, 0, 1), (1, 0, 1), (0, 1, 1), (1, 1, 1)], dtype=float)
    vals = np.empty((M, 8))
    for k, o in enumerate(offs.astype(int)):
        vals[:, k] = D[idx[:, 0] + o[0], idx[:, 1] + o[1], idx[:, 2] + o[2]]
    edges = [(0, 1), (2, 3), (4, 5), (6, 7), (0, 2), (1, 3), (4, 6), (5, 7),
             (0, 4), (1, 5), (2, 6), (3, 7)]
    acc = np.zeros((M, 3))
    cnt = np.zeros(M)
    for a, b in edges:
        va, vb = vals[:, a], vals[:, b]
        msk = (va < 0) != (vb < 0)
        t = va[msk] / (va[msk] - vb[msk])
        acc[msk] += offs[a] + t[:, None] * (offs[b] - offs[a])
        cnt[msk] += 1
    V = bmin + (idx + acc / cnt[:, None]) * h
    vid = np.full(tuple(n - 1), -1, dtype=np.int64)
    vid[idx[:, 0], idx[:, 1], idx[:, 2]] = np.arange(M)
    quads = []
    # x-directed grid edges
    e = S[:-1, 1:-1, 1:-1] != S[1:, 1:-1, 1:-1]
    i, j, k = np.nonzero(e)
    j, k = j + 1, k + 1
    q = np.stack([vid[i, j, k], vid[i, j - 1, k], vid[i, j - 1, k - 1], vid[i, j, k - 1]], 1)
    flip = ~S[i, j, k]
    q[flip] = q[flip][:, ::-1]
    quads.append(q)
    # y-directed
    e = S[1:-1, :-1, 1:-1] != S[1:-1, 1:, 1:-1]
    i, j, k = np.nonzero(e)
    i, k = i + 1, k + 1
    q = np.stack([vid[i, j, k], vid[i, j, k - 1], vid[i - 1, j, k - 1], vid[i - 1, j, k]], 1)
    flip = ~S[i, j, k]
    q[flip] = q[flip][:, ::-1]
    quads.append(q)
    # z-directed
    e = S[1:-1, 1:-1, :-1] != S[1:-1, 1:-1, 1:]
    i, j, k = np.nonzero(e)
    i, j = i + 1, j + 1
    q = np.stack([vid[i, j, k], vid[i - 1, j, k], vid[i - 1, j - 1, k], vid[i, j - 1, k]], 1)
    flip = ~S[i, j, k]
    q[flip] = q[flip][:, ::-1]
    quads.append(q)
    Q = np.concatenate(quads, 0)
    # Newton projection onto the surface
    for _ in range(project):
        d = sdf(V)
        g = sdf_grad(sdf, V, h * 0.05)
        gn2 = (g * g).sum(1) + 1e-12
        step = (d / gn2)[:, None] * g
        sl = np.linalg.norm(step, axis=1)
        step *= np.minimum(1.0, (0.75 * h) / (sl + 1e-12))[:, None]
        V = V - step
    return V, Q


def sdf_mesh(name, sdf, bmin, bmax, h, materials, target_tris=None, face_mat_fn=None,
             keep_fn=None):
    """Mesh an SDF with surface nets, optionally decimate and assign materials.

    face_mat_fn(centroids) -> slot index per face (evaluated after decimation)
    keep_fn(centroids) -> bool mask of faces to keep (e.g. drop hidden faces)
    """
    V, Q = surface_nets(sdf, bmin, bmax, h)
    obj = mesh_object(name, V, Q, materials, smooth=True)
    if target_tris:
        decimate(obj, target_tris)
    me = obj.data
    if keep_fn is not None:
        cents = np.array([p.center for p in me.polygons])
        keep = keep_fn(cents)
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.faces.ensure_lookup_table()
        dead = [f for f, kf in zip(bm.faces, keep) if not kf]
        bmesh.ops.delete(bm, geom=dead, context='FACES')
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context='VERTS')
        bm.to_mesh(me)
        bm.free()
    if face_mat_fn is not None:
        cents = np.array([p.center for p in me.polygons])
        me.polygons.foreach_set('material_index', np.asarray(face_mat_fn(cents), dtype=np.int32))
    me.shade_smooth()
    me.update()
    return obj


def sdf_raycast(sdf, origin, direction, tmax=3.0):
    """Sphere-trace a single ray, return hit point (Vector) or None."""
    o = np.asarray(origin, dtype=float)
    d = np.asarray(direction, dtype=float)
    d = d / np.linalg.norm(d)
    t = 0.0
    for _ in range(400):
        p = o + d * t
        dist = float(sdf(p[None, :])[0])
        if abs(dist) < 1e-5:
            return Vector(p)
        t += dist * 0.8
        if t > tmax:
            return None
    return Vector(o + d * t)


def sdf_normal(sdf, p, eps=1e-4):
    g = sdf_grad(sdf, np.asarray(p, dtype=float)[None, :], eps)[0]
    return Vector(g).normalized()


# --------------------------------------------------------------------------
# Assembly
# --------------------------------------------------------------------------


def clean_mesh(obj, merge_dist=0.0):
    """Remove loose verts/edges (and optionally weld) without touching normals."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    loose_e = [e for e in bm.edges if not e.link_faces]
    if loose_e:
        bmesh.ops.delete(bm, geom=loose_e, context='EDGES')
    loose_v = [v for v in bm.verts if not v.link_faces]
    if loose_v:
        bmesh.ops.delete(bm, geom=loose_v, context='VERTS')
    changed = bool(loose_e or loose_v)
    if changed:
        bm.to_mesh(me)
    bm.free()
    return changed


def assemble(name, parts, col_name, origin='bottom', fit=None):
    """Join parts into one mesh object called `name` and normalise its origin.

    origin='bottom': rests on z=0, bbox centred on x=0,y=0 (Blender space)
    origin='axis'  : rests on z=0, modelled vertical axis kept at x=0,y=0
    origin='center': bbox centred on the origin
    fit=(max_half_width, max_height): uniform scale-down if the asset exceeds it
    """
    for p in parts:
        apply_modifiers(p)
    for p in parts:
        clean_mesh(p)
    bpy.ops.object.select_all(action='DESELECT')
    view_layer = bpy.context.view_layer
    for p in parts:
        p.select_set(True)
    view_layer.objects.active = parts[0]
    if len(parts) > 1:
        with bpy.context.temp_override(active_object=parts[0], selected_objects=parts,
                                       selected_editable_objects=parts):
            bpy.ops.object.join()
    obj = parts[0]
    obj.name = name
    obj.data.name = name
    # Triangulate n-gons ourselves (ear clipping, custom normals kept): Blender's
    # beautified n-gon tessellation is not stable run to run, which made the
    # exported index buffers differ between otherwise identical builds.
    if any(len(p.vertices) > 4 for p in obj.data.polygons):
        tri = obj.modifiers.new('Triangulate', 'TRIANGULATE')
        tri.min_vertices = 5
        tri.ngon_method = 'CLIP'
        tri.keep_custom_normals = True
        apply_modifiers(obj)
        obj.data.name = name
    pts = np.array([v.co[:] for v in obj.data.vertices])
    lo, hi = pts.min(0), pts.max(0)
    if origin == 'bottom':
        off = Vector((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))
    elif origin == 'axis':
        # keep the modelled vertical axis at x=0,y=0; only drop onto z=0
        off = Vector((0.0, 0.0, -lo[2]))
    else:
        off = Vector((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -(lo[2] + hi[2]) / 2))
    obj.data.transform(Matrix.Translation(off))
    if fit is not None:
        pts = np.array([v.co[:] for v in obj.data.vertices])
        half = float(np.abs(pts[:, :2]).max())
        height = float(pts[:, 2].max() - pts[:, 2].min())
        s = min(1.0, fit[0] / half, fit[1] / height)
        if s < 1.0:
            obj.data.transform(Matrix.Scale(s, 4))
    obj.data.update()
    # move into the asset collection
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    collection(col_name).objects.link(obj)
    obj.select_set(False)
    return obj


def qa_mesh(obj):
    """Per connected component: closed or open, and closed ones must have a
    positive signed volume (outward normals).  Also counts loose verts."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    seen = set()
    comps = open_comps = flipped = 0
    for f in bm.faces:
        if f.index in seen:
            continue
        seen.add(f.index)
        stack, comp = [f], []
        while stack:
            g = stack.pop()
            comp.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        comps += 1
        edges = {e for g in comp for e in g.edges}
        if not all(len(e.link_faces) == 2 for e in edges):
            open_comps += 1
            continue
        vol = 0.0
        for g in comp:
            vs = [v.co for v in g.verts]
            for i in range(1, len(vs) - 1):
                vol += vs[0].dot(vs[i].cross(vs[i + 1]))
        if vol < 0:
            flipped += 1
    loose = sum(1 for v in bm.verts if not v.link_faces)
    bm.free()
    return dict(components=comps, open=open_comps, flipped=flipped, loose=loose)


def remove_object(obj):
    me = obj.data if obj.type == 'MESH' else None
    bpy.data.objects.remove(obj, do_unlink=True)
    if me is not None and me.users == 0:
        bpy.data.meshes.remove(me)


def bbox(obj):
    pts = np.array([v.co[:] for v in obj.data.vertices])
    return pts.min(0), pts.max(0)
