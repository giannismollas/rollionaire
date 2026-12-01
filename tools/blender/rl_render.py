"""Preview rendering: soft studio, 3/4 camera, labels, contact sheets, coverage check."""
import math
import os

import bpy
import numpy as np
from mathutils import Vector

from rl_common import DEG, arc, collection, get_material, set_base_color, hex_linear

STUDIO = '_studio'

# Player colours used to tint PlayerColor in previews (runtime look check).
PREVIEW_COLORS = [
    ('red', '#E5484D'), ('blue', '#3E7BFA'), ('yellow', '#F5C518'), ('green', '#30A46C'),
    ('violet', '#8E4EC6'), ('pink', '#E93D82'), ('orange', '#F76B15'), ('teal', '#12A594'),
]


def setup_render(res=640, samples=64):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    cy = sc.cycles
    cy.device = 'CPU'
    cy.samples = samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.02
    cy.use_denoising = True
    try:
        cy.denoiser = 'OPENIMAGEDENOISE'
    except TypeError:
        pass
    cy.max_bounces = 12
    cy.diffuse_bounces = 3
    cy.glossy_bounces = 4
    cy.transmission_bounces = 10
    cy.transparent_max_bounces = 8
    cy.caustics_reflective = False
    cy.caustics_refractive = True      # lets light reach inside glass domes / portholes
    cy.blur_glossy = 1.0
    cy.seed = 7
    r = sc.render
    r.resolution_x = res
    r.resolution_y = res
    r.resolution_percentage = 100
    r.film_transparent = False
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGB'
    # ACES 1.3 is the closest match to three.js ACESFilmicToneMapping used in game
    for vt in ('ACES 1.3', 'AgX', 'Filmic', 'Standard'):
        try:
            sc.view_settings.view_transform = vt
            break
        except TypeError:
            continue
    try:
        sc.view_settings.look = 'None'
    except TypeError:
        pass
    sc.view_settings.exposure = 0.0


def _studio_material():
    mat = bpy.data.materials.get('_StudioBackdrop')
    if mat is None:
        mat = bpy.data.materials.new('_StudioBackdrop')
        mat.use_nodes = True
        bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        bsdf.inputs['Base Color'].default_value = (*hex_linear('#C9CACF'), 1.0)
        bsdf.inputs['Roughness'].default_value = 0.85
    return mat


def _label_material():
    mat = bpy.data.materials.get('_LabelInk')
    if mat is None:
        mat = bpy.data.materials.new('_LabelInk')
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        em = nt.nodes.new('ShaderNodeEmission')
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(em.outputs[0], out.inputs[0])
        em.inputs['Color'].default_value = (0.035, 0.036, 0.045, 1.0)
        em.inputs['Strength'].default_value = 1.0
    return mat


def _look_at(obj, target):
    d = Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


def build_studio(az=35.0):
    """Curved backdrop sweep + 4 soft area lights + dim grey world."""
    col = collection(STUDIO)
    # sweep profile in (y, z): floor -> curve -> wall at +y
    prof = [(-40.0, 0.0), (3.0, 0.0)] + arc((3.0, 5.0), 5.0, -90, 0, 24)[1:] + [(8.0, 40.0)]
    verts, faces = [], []
    for (y, z) in prof:
        verts.append((-40.0, y, z))
        verts.append((40.0, y, z))
    for i in range(len(prof) - 1):
        a = 2 * i
        faces.append((a, a + 1, a + 3, a + 2))
    me = bpy.data.meshes.new('_backdrop')
    me.from_pydata(verts, [], faces)
    me.shade_smooth()
    me.materials.append(_studio_material())
    bd = bpy.data.objects.new('_backdrop', me)
    col.objects.link(bd)
    bd.rotation_euler = (0, 0, az * DEG)

    world = bpy.data.worlds.new('_studio_world')
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.62, 0.63, 0.66, 1.0)
    bg.inputs['Strength'].default_value = 0.55
    bpy.context.scene.world = world

    def area(name, rel_az, el, dist, power, size):
        a = (az + rel_az) * DEG
        e = el * DEG
        loc = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * dist
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy = power
        ld.shape = 'DISK'
        ld.size = size
        ob = bpy.data.objects.new(name, ld)
        col.objects.link(ob)
        ob.location = loc
        _look_at(ob, (0, 0, 0.4))
        return ob

    area('_key', -50, 48, 7.0, 900, 4.0)
    area('_fill', 70, 22, 7.0, 260, 5.0)
    area('_rim', 165, 40, 7.0, 520, 3.0)
    area('_top', 0, 88, 7.0, 300, 6.0)

    cam_data = bpy.data.cameras.new('_cam')
    cam_data.lens = 70
    cam_data.sensor_width = 36
    cam_data.clip_start = 0.05
    cam_data.clip_end = 300
    cam = bpy.data.objects.new('_cam', cam_data)
    col.objects.link(cam)
    bpy.context.scene.camera = cam

    cu = bpy.data.curves.new('_label', 'FONT')
    cu.body = 'label'
    cu.align_x = 'CENTER'
    cu.align_y = 'CENTER'
    cu.size = 0.028
    lab = bpy.data.objects.new('_label', cu)
    lab.data.materials.append(_label_material())
    col.objects.link(lab)
    lab.parent = cam
    lab.location = (0.0, -0.228, -1.0)
    for attr in ('visible_shadow', 'visible_diffuse', 'visible_glossy', 'visible_transmission',
                 'visible_volume_scatter'):
        setattr(lab, attr, False)
    return cam, lab


def frame(cam, lo, hi, az=35.0, el=35.0, margin=0.82):
    """Place the camera on a az/el ray so the box [lo, hi] fills the frame."""
    lo, hi = Vector(lo), Vector(hi)
    target = (lo + hi) / 2
    a, e = az * DEG, el * DEG
    dirv = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    fwd = -dirv
    right = fwd.cross(Vector((0, 0, 1))).normalized()
    up = right.cross(fwd).normalized()
    tanh = math.tan(math.atan(cam.data.sensor_width / 2 / cam.data.lens)) * margin
    need = 0.0
    for x in (lo.x, hi.x):
        for y in (lo.y, hi.y):
            for z in (lo.z, hi.z):
                rel = Vector((x, y, z)) - target
                px, py, pz = rel.dot(right), rel.dot(up), rel.dot(fwd)
                # keep a bit more room at the bottom for the label
                need = max(need, abs(px) / tanh - pz, abs(py) / tanh - pz)
    cam.location = target + dirv * need
    cam.data.shift_y = -0.045
    _look_at(cam, target)


def _set_only_visible(objs):
    keep = set(o.name for o in objs)
    studio = collection(STUDIO)
    for o in bpy.data.objects:
        if o.name in studio.objects:
            continue
        o.hide_render = o.name not in keep


def render_asset(obj, path, label, lo=None, hi=None, az=35.0, el=35.0, margin=0.82,
                 hover=0.0):
    """Render one asset.  Centre-origin assets are lifted to sit on (or hover
    `hover` above) the studio floor for the picture only."""
    sc = bpy.context.scene
    cam = sc.camera
    lab = bpy.data.objects['_label']
    lab.data.body = label
    pts = np.array([v.co[:] for v in obj.data.vertices])
    lift = max(0.0, -float(pts[:, 2].min())) + hover
    if lo is None:
        lo, hi = pts.min(0), pts.max(0)
    lo = np.asarray(lo, dtype=float) + (0, 0, lift)
    hi = np.asarray(hi, dtype=float) + (0, 0, lift)
    obj.location = (0.0, 0.0, lift)
    frame(cam, lo, hi, az=az, el=el, margin=margin)
    _set_only_visible([obj])
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    obj.location = (0.0, 0.0, 0.0)


def contact_sheet(paths, out_path, cols=4, downscale=2):
    imgs = [bpy.data.images.load(p, check_existing=False) for p in paths]
    w, h = imgs[0].size
    tw, th = w // downscale, h // downscale
    rows = int(math.ceil(len(imgs) / cols))
    sheet = None
    for i, im in enumerate(imgs):
        px = np.empty(w * h * 4, dtype=np.float32)
        im.pixels.foreach_get(px)
        px = px.reshape(h, w, 4)
        if sheet is None:   # fill empty cells with the studio background tone
            bgc = px[h - 8:h - 2, 2:8].reshape(-1, 4).mean(0)
            sheet = np.tile(bgc.astype(np.float32), (rows * th, cols * tw, 1))
        px = px[:th * downscale, :tw * downscale].reshape(th, downscale, tw, downscale, 4).mean((1, 3))
        r, c = divmod(i, cols)
        y0 = (rows - 1 - r) * th
        sheet[y0:y0 + th, c * tw:(c + 1) * tw] = px
        bpy.data.images.remove(im)
    out = bpy.data.images.new('_sheet', cols * tw, rows * th, alpha=False)
    out.pixels.foreach_set(sheet.ravel())
    out.filepath_raw = out_path
    out.file_format = 'PNG'
    out.save()
    bpy.data.images.remove(out)


def player_color_coverage(obj, tmp_dir, el=50.0, azimuths=(0, 90, 180, 270), res=200):
    """Fraction of the token's visible pixels that use PlayerColor (flat ID render)."""
    sc = bpy.context.scene
    saved = dict(engine=sc.render.engine, transp=sc.render.film_transparent,
                 res=(sc.render.resolution_x, sc.render.resolution_y),
                 path=sc.render.filepath, vt=sc.view_settings.view_transform,
                 cmode=sc.render.image_settings.color_mode)
    sc.render.image_settings.color_mode = 'RGBA'
    mats = list(obj.data.materials)
    saved_cols = {m.name: tuple(m.diffuse_color) for m in mats}
    for m in mats:
        m.diffuse_color = (1, 0, 0, 1) if m.name == 'PlayerColor' else (0, 0, 1, 1)
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.light = 'FLAT'
    sh.color_type = 'MATERIAL'
    sh.show_shadows = False
    sh.show_cavity = False
    sh.show_object_outline = False
    sh.show_specular_highlight = False
    sc.display.render_aa = 'OFF'
    sc.render.film_transparent = True
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    sc.view_settings.view_transform = 'Standard'
    hidden = []
    for o in collection(STUDIO).objects:
        if not o.hide_render:
            o.hide_render = True
            hidden.append(o)
    _set_only_visible([obj])
    os.makedirs(tmp_dir, exist_ok=True)
    fracs = []
    pts = np.array([v.co[:] for v in obj.data.vertices])
    lo, hi = pts.min(0), pts.max(0)
    for az in azimuths:
        frame(sc.camera, lo, hi, az=az, el=el, margin=0.9)
        p = os.path.join(tmp_dir, 'cov_%d.png' % az)
        sc.render.filepath = p
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(p, check_existing=False)
        px = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32)
        im.pixels.foreach_get(px)
        bpy.data.images.remove(im)
        os.remove(p)
        px = px.reshape(-1, 4)
        vis = px[:, 3] > 0.5
        red = vis & (px[:, 0] > px[:, 2])
        fracs.append(red.sum() / max(1, vis.sum()))
    for o in hidden:
        o.hide_render = False
    for m in mats:
        m.diffuse_color = saved_cols[m.name]
    sc.render.engine = saved['engine']
    sc.render.film_transparent = saved['transp']
    sc.render.resolution_x, sc.render.resolution_y = saved['res']
    sc.render.filepath = saved['path']
    sc.view_settings.view_transform = saved['vt']
    sc.render.image_settings.color_mode = saved['cmode']
    return fracs


def render_lineup(objs, path, label, cols=6, gap=0.45, el=50.0, az=0.0, res=(1600, 800),
                  tint=True, hover=None):
    """Assets side by side (rows of `cols`, front row nearest) from the game's
    ~50 deg camera; tokens tinted with different player colours through
    object-level material overrides.  hover: {name: extra lift}."""
    sc = bpy.context.scene
    studio = collection(STUDIO)
    hover = hover or {}
    saved_res = (sc.render.resolution_x, sc.render.resolution_y)
    sc.render.resolution_x, sc.render.resolution_y = res
    dups, temp = [], []
    xs = []
    y_row = 0.0
    for r0 in range(0, len(objs), cols):
        row = objs[r0:r0 + cols]
        boxes = []
        for obj in row:
            pts = np.array([v.co[:] for v in obj.data.vertices])
            boxes.append((pts.min(0), pts.max(0)))
        total = sum(mx[0] - mn[0] for (mn, mx) in boxes) + gap * (len(row) - 1)
        depth = max(mx[1] - mn[1] for (mn, mx) in boxes)
        x = -total / 2
        for k, (obj, (mn, mx)) in enumerate(zip(row, boxes)):
            i = r0 + k
            d = bpy.data.objects.new(obj.name + '_lineup', obj.data)
            studio.objects.link(d)
            lift = max(0.0, -float(mn[2])) + hover.get(obj.name, 0.0)
            d.location = (x - mn[0], y_row + depth / 2 - (mn[1] + mx[1]) / 2, lift)
            x += (mx[0] - mn[0]) + gap
            xs.append((d.location.copy(), mn, mx))
            _tint_dup(d, i, tint, temp)
            dups.append(d)
        y_row += depth + gap
    for o in bpy.data.objects:
        if o.name not in studio.objects:
            o.hide_render = True
    _finish_lineup(sc, xs, dups, temp, path, label, res, saved_res, az, el)


def _tint_dup(d, i, tint, temp):
    if not tint:
        return
    for slot in d.material_slots:
        if slot.material is not None and slot.material.name == 'PlayerColor':
            m = slot.material.copy()
            rgb = hex_linear(PREVIEW_COLORS[i % len(PREVIEW_COLORS)][1])
            bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
            bsdf.inputs['Base Color'].default_value = (*rgb, 1.0)
            temp.append(m)
            slot.link = 'OBJECT'
            slot.material = m


def _finish_lineup(sc, xs, dups, temp, path, label, res, saved_res, az, el):
    """Frame all placed duplicates, render, then remove duplicates and temp materials."""
    lo = np.min([loc[:] + mn for (loc, mn, mx) in xs], 0)
    hi = np.max([loc[:] + mx for (loc, mn, mx) in xs], 0)
    lab = bpy.data.objects['_label']
    lab.data.body = label
    aspect = res[1] / res[0]
    saved_lab = (lab.location.y, lab.data.size)
    lab.location.y = saved_lab[0] * aspect
    lab.data.size = saved_lab[1] * aspect * 0.7
    frame(sc.camera, lo, hi, az=az, el=el, margin=0.9)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    lab.location.y, lab.data.size = saved_lab
    for d in dups:
        bpy.data.objects.remove(d, do_unlink=True)
    for m in temp:
        bpy.data.materials.remove(m)
    sc.render.resolution_x, sc.render.resolution_y = saved_res


def tint_player_color(hex_color):
    set_base_color('PlayerColor', hex_color)


def reset_player_color():
    set_base_color('PlayerColor', '#EDEDED')
