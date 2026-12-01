"""dice.glb: one rounded six-sided die with concave spherical pips."""
import bpy
from mathutils import Matrix, Vector

from rl_common import (DEG, add_weighted_normals, apply_modifiers, assemble, collection,
                       remove_object, rounded_box, rot_to, uv_sphere)

COL = 'dice'

EDGE = 1.0
BEVEL = 0.13          # corner/edge radius
PIP_RADIUS = 0.08     # radius of the visible dent circle
PIP_DEPTH = 0.045     # dent depth
PIP_OFFSET = 0.25     # distance of corner pips from the face centre

# Blender-space face normal -> value.  Exporter maps Blender (x,y,z) -> glTF (x,z,-y):
# +Z=1 (glTF +Y), -Z=6 (-Y), +X=2, -X=5, -Y=3 (glTF +Z), +Y=4 (glTF -Z).
FACES = [((0, 0, 1), 1), ((0, 0, -1), 6), ((1, 0, 0), 2), ((-1, 0, 0), 5),
         ((0, -1, 0), 3), ((0, 1, 0), 4)]

G = PIP_OFFSET
LAYOUTS = {
    1: [(0, 0)],
    2: [(-G, -G), (G, G)],
    3: [(-G, -G), (0, 0), (G, G)],
    4: [(-G, -G), (G, -G), (-G, G), (G, G)],
    5: [(-G, -G), (G, -G), (0, 0), (-G, G), (G, G)],
    6: [(-G, -G), (-G, 0), (-G, G), (G, -G), (G, 0), (G, G)],
}


def _tangents(n):
    n = Vector(n)
    up = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((0, 1, 0))
    t1 = up.cross(n).normalized()
    t2 = n.cross(t1).normalized()
    return t1, t2


def die():
    body = rounded_box('die_body', (EDGE, EDGE, EDGE), BEVEL, ['Body', 'Pips'], m=5)
    rs = (PIP_RADIUS ** 2 + PIP_DEPTH ** 2) / (2 * PIP_DEPTH)   # cutter sphere radius
    cutters = collection('_die_cutters')
    cut_objs = []
    for normal, value in FACES:
        n = Vector(normal)
        t1, t2 = _tangents(n)
        for (u, v) in LAYOUTS[value]:
            c = n * (EDGE / 2 + rs - PIP_DEPTH) + t1 * u + t2 * v
            s = uv_sphere('pip_%d' % value, ['Pips'], center=c, radii=(rs, rs, rs),
                          segs=24, rings=18, rot=rot_to(n))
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
    # rebuild clean normals: smooth, crisp dent rims, flat faces stay flat
    if me.has_custom_normals:
        for name in ('custom_normal',):
            if name in me.attributes:
                me.attributes.remove(me.attributes[name])
    me.shade_smooth()
    me.set_sharp_from_angle(angle=35 * DEG)
    add_weighted_normals(body)
    apply_modifiers(body)
    return assemble('die', [body], COL, origin='center')


BUILDERS = [('die', die)]
