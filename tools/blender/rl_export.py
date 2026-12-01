"""GLB export, manifest generation and post-export verification.

The manifest and all checks are computed by parsing the exported .glb files
directly (JSON chunk + binary buffer), i.e. in glTF / three.js coordinates
(Y up, front = +Z), independent of the Blender scene.
"""
import json
import os
import re
import struct

import bpy
import numpy as np

GLB_MAGIC = 0x46546C67
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942

_COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16,
         5125: np.uint32, 5126: np.float32}
_NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT2': 4, 'MAT3': 9, 'MAT4': 16}


def export_glb(objs, path):
    """Export exactly `objs` (one top-level node each) to a binary glTF."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.hide_render = False
        o.hide_set(False)
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    wanted = dict(
        filepath=path, export_format='GLB', use_selection=True, use_visible=False,
        use_renderable=False, use_active_collection=False, export_apply=True,
        export_yup=True, export_cameras=False, export_lights=False,
        export_texcoords=False, export_normals=True, export_tangents=False,
        export_materials='EXPORT', export_vertex_color='NONE', export_attributes=False,
        export_extras=False, export_animations=False, export_skins=False,
        export_morph=False, export_draco_mesh_compression_enable=False,
        export_meshopt_compression_enable=False, use_mesh_edges=False,
        use_mesh_vertices=False, export_gpu_instances=False, export_shared_accessors=False,
        export_hierarchy_flatten_objs=False, export_unused_images=False,
        export_unused_textures=False, export_original_specular=False,
        will_save_settings=False, export_copyright='Rollionaire asset pack',
    )
    valid = {p.identifier for p in bpy.ops.export_scene.gltf.get_rna_type().properties}
    kwargs = {k: v for k, v in wanted.items() if k in valid}
    bpy.ops.export_scene.gltf(**kwargs)
    bpy.ops.object.select_all(action='DESELECT')


def write_glb(path, gltf, binchunk):
    js = json.dumps(gltf, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
    js += b' ' * ((4 - len(js) % 4) % 4)
    binchunk = bytes(binchunk) + b'\x00' * ((4 - len(binchunk) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(binchunk)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', GLB_MAGIC, 2, total))
        f.write(struct.pack('<II', len(js), CHUNK_JSON))
        f.write(js)
        f.write(struct.pack('<II', len(binchunk), CHUNK_BIN))
        f.write(binchunk)


def append_glb(base_path, extra_path, out_path):
    """Append the scene nodes of `extra_path` to `base_path` (append-only).

    Every JSON array of the base (nodes, meshes, accessors, bufferViews,
    materials) stays an exact prefix of the result and the base binary chunk
    stays a byte-exact prefix of the new one, so existing nodes keep their
    indices and bytes.  Materials are shared by name; a shared name must have
    an identical definition in both files.
    """
    base, bb = read_glb(base_path)
    extra, eb = read_glb(extra_path)
    out = json.loads(json.dumps(base))
    off = len(bb)                                  # GLB chunks are 4-byte aligned
    mats = out.setdefault('materials', [])
    by_name = {m['name']: i for i, m in enumerate(mats)}
    mat_map = {}
    for i, m in enumerate(extra.get('materials', [])):
        if m['name'] in by_name:
            if mats[by_name[m['name']]] != m:
                raise ValueError('shared material %r differs between stages' % m['name'])
            mat_map[i] = by_name[m['name']]
        else:
            mat_map[i] = len(mats)
            by_name[m['name']] = len(mats)
            mats.append(m)
    bv0 = len(out['bufferViews'])
    for bv in extra['bufferViews']:
        nb = dict(bv)
        nb['buffer'] = 0
        nb['byteOffset'] = bv.get('byteOffset', 0) + off
        out['bufferViews'].append(nb)
    ac0 = len(out['accessors'])
    for a in extra['accessors']:
        na = dict(a)
        if 'bufferView' in na:
            na['bufferView'] += bv0
        out['accessors'].append(na)
    me0 = len(out['meshes'])
    for m in extra['meshes']:
        nm = json.loads(json.dumps(m))
        for p in nm['primitives']:
            p['attributes'] = {k: v + ac0 for k, v in p['attributes'].items()}
            if 'indices' in p:
                p['indices'] += ac0
            if 'material' in p:
                p['material'] = mat_map[p['material']]
        out['meshes'].append(nm)
    no0 = len(out['nodes'])
    for n in extra['nodes']:
        nn = json.loads(json.dumps(n))
        if 'mesh' in nn:
            nn['mesh'] += me0
        if 'children' in nn:
            nn['children'] = [c + no0 for c in nn['children']]
        out['nodes'].append(nn)
    sc = out['scenes'][out.get('scene', 0)]
    sc['nodes'] = sc['nodes'] + [i + no0 for i in extra['scenes'][extra.get('scene', 0)]['nodes']]
    for key in ('extensionsUsed', 'extensionsRequired'):
        merged = list(out.get(key, []))
        for e in extra.get(key, []):
            if e not in merged:
                merged.append(e)
        if merged:
            out[key] = merged
    out['buffers'][0]['byteLength'] = off + extra['buffers'][0]['byteLength']
    write_glb(out_path, out, bb + eb[:extra['buffers'][0]['byteLength']])


def check_prefix(old_path, new_path):
    """True if every JSON array / the BIN chunk of old_path is a prefix of new_path
    (i.e. the old nodes are byte-for-byte unchanged)."""
    a, ab = read_glb(old_path)
    b, bb = read_glb(new_path)
    for key in ('nodes', 'meshes', 'accessors', 'bufferViews', 'materials'):
        if b.get(key, [])[:len(a.get(key, []))] != a.get(key, []):
            return False, key
    if bb[:len(ab)] != ab:
        return False, 'bin'
    return True, ''


# --------------------------------------------------------------------------
# GLB reading
# --------------------------------------------------------------------------


def read_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, version, length = struct.unpack_from('<III', data, 0)
    assert magic == GLB_MAGIC, 'not a GLB: %s' % path
    off = 12
    gltf, binchunk = None, b''
    while off < length:
        clen, ctype = struct.unpack_from('<II', data, off)
        off += 8
        chunk = data[off:off + clen]
        off += clen
        if ctype == CHUNK_JSON:
            gltf = json.loads(chunk.decode('utf-8'))
        elif ctype == CHUNK_BIN:
            binchunk = chunk
    return gltf, binchunk


def accessor(gltf, binchunk, idx):
    acc = gltf['accessors'][idx]
    bv = gltf['bufferViews'][acc['bufferView']]
    dt = np.dtype(_COMP[acc['componentType']])
    nc = _NCOMP[acc['type']]
    count = acc['count']
    base = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    stride = bv.get('byteStride', 0) or dt.itemsize * nc
    if stride == dt.itemsize * nc:
        arr = np.frombuffer(binchunk, dtype=dt, count=count * nc, offset=base)
        return arr.reshape(count, nc) if nc > 1 else arr
    rows = [np.frombuffer(binchunk, dtype=dt, count=nc, offset=base + i * stride)
            for i in range(count)]
    return np.stack(rows)


def _node_matrix(node):
    if 'matrix' in node:
        return np.array(node['matrix'], dtype=float).reshape(4, 4).T
    t = np.array(node.get('translation', [0, 0, 0]), dtype=float)
    q = node.get('rotation', [0, 0, 0, 1])
    s = np.array(node.get('scale', [1, 1, 1]), dtype=float)
    x, y, z, w = q
    R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    M = np.eye(4)
    M[:3, :3] = R * s[None, :]
    M[:3, 3] = t
    return M


def _collect(gltf, binchunk, node_idx, parent_M, out):
    node = gltf['nodes'][node_idx]
    M = parent_M @ _node_matrix(node)
    if 'mesh' in node:
        for prim in gltf['meshes'][node['mesh']]['primitives']:
            pos = accessor(gltf, binchunk, prim['attributes']['POSITION']).astype(float)
            posw = (np.c_[pos, np.ones(len(pos))] @ M.T)[:, :3]
            if 'indices' in prim:
                idx = accessor(gltf, binchunk, prim['indices']).astype(np.int64)
            else:
                idx = np.arange(len(pos))
            mat = gltf['materials'][prim['material']]['name'] if 'material' in prim else None
            out.append(dict(pos=posw, idx=idx.reshape(-1, 3), material=mat,
                            mode=prim.get('mode', 4)))
    for c in node.get('children', []):
        _collect(gltf, binchunk, c, M, out)


def scene_nodes(path):
    """Return {top_level_node_name: [primitive dicts]} for the default scene."""
    gltf, binchunk = read_glb(path)
    scene = gltf['scenes'][gltf.get('scene', 0)]
    res = {}
    for ni in scene['nodes']:
        prims = []
        _collect(gltf, binchunk, ni, np.eye(4), prims)
        res[gltf['nodes'][ni]['name']] = prims
    return gltf, res


# --------------------------------------------------------------------------
# Manifest
# --------------------------------------------------------------------------


def node_summary(prims):
    allpos = np.concatenate([p['pos'] for p in prims], 0)
    lo, hi = allpos.min(0), allpos.max(0)
    mats = []
    for p in prims:
        if p['material'] and p['material'] not in mats:
            mats.append(p['material'])
    tris = int(sum(len(p['idx']) for p in prims if p['mode'] == 4))
    clean = lambda v: round(float(v), 4) + 0.0   # noqa: E731  (+0.0 turns -0.0 into 0.0)
    return dict(bbox=dict(min=[clean(v) for v in lo], max=[clean(v) for v in hi]),
                triangles=tris, materials=mats)


def build_manifest(models_dir, files, expected):
    """files: ordered list of glb names; expected: {file: [node names in order]}."""
    manifest = dict(
        generator='tools/blender/build_assets.py (Blender %s)' % bpy.app.version_string,
        units='1 unit = 1 board unit; glTF Y-up, front faces +Z',
        origin=('bottom-center: every node rests on y=0 and its main vertical axis is at '
                'x=0,z=0. Exceptions: die and cloud are centred on the origin.'),
        notes=dict(
            tokens=('origin is the token\'s vertical axis (sits on the centre of its base '
                    'disc); bboxes of asymmetric tokens (e.g. the 3-fin rocket) are therefore '
                    'not exactly symmetric'),
            flag='pole (and its small round foot) stands on the origin; the pennant points +X',
            materials=('PlayerColor is shared by every token in tokens.glb and by the flag in '
                       'props.glb; clone it per instance before tinting'),
            loading=('nodes with several materials load in three.js as a Group of Meshes '
                     '(one per material); single-material nodes load as a Mesh'),
        ),
        files={},
    )
    problems = []
    total = 0
    for fname in files:
        path = os.path.join(models_dir, fname)
        if not os.path.exists(path):
            problems.append('missing file %s' % fname)
            continue
        gltf, nodes = scene_nodes(path)
        size = os.path.getsize(path)
        total += size
        for forbidden in ('cameras', 'animations', 'skins'):
            if gltf.get(forbidden):
                problems.append('%s contains %s' % (fname, forbidden))
        if 'KHR_lights_punctual' in json.dumps(gltf.get('extensions', {})):
            problems.append('%s contains lights' % fname)
        names = list(nodes.keys())
        exp = expected.get(fname, [])
        if sorted(names) != sorted(exp):
            problems.append('%s top-level nodes %s != expected %s' % (fname, names, exp))
        entries = []
        for name in exp:
            if name in nodes:
                e = dict(name=name)
                e.update(node_summary(nodes[name]))
                entries.append(e)
        manifest['files'][fname] = dict(sizeBytes=size, nodes=entries)
    manifest['totalSizeBytes'] = total
    return manifest, problems


def write_manifest(models_dir, files, expected):
    manifest, problems = build_manifest(models_dir, files, expected)
    text = json.dumps(manifest, indent=2)
    # keep short number / string arrays on one line for readability
    text = re.sub(r'\[\s+([^\[\]{}]*?)\s+\]',
                  lambda m: '[' + ', '.join(s.strip() for s in m.group(1).split(',')) + ']', text)
    with open(os.path.join(models_dir, 'manifest.json'), 'w', encoding='utf-8') as f:
        f.write(text + '\n')
    return manifest, problems


# --------------------------------------------------------------------------
# Die face verification (glTF space)
# --------------------------------------------------------------------------

EXPECTED_DIE = {'+Y': 1, '-Y': 6, '+X': 2, '-X': 5, '+Z': 3, '-Z': 4}


def _components(tris):
    """Connected components of triangles sharing vertices (union-find)."""
    parent = {}

    def find(a):
        while parent.setdefault(a, a) != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for t in tris:
        ra = find(int(t[0]))
        for v in t[1:]:
            rb = find(int(v))
            if ra != rb:
                parent[rb] = ra
    comps = {}
    for i, t in enumerate(tris):
        comps.setdefault(find(int(t[0])), []).append(i)
    return list(comps.values())


def verify_die(path):
    """Count pip dents per cube face in the exported GLB (glTF coordinates)."""
    _, nodes = scene_nodes(path)
    prims = nodes['die']
    pip = [p for p in prims if p['material'] == 'Pips']
    assert pip, 'no Pips primitive'
    report = {}
    for p in pip:
        tris = p['idx']
        cents = p['pos'][tris].mean(1)
        for comp in _components(tris):
            c = cents[comp].mean(0)
            ax = int(np.argmax(np.abs(c)))
            key = ('+' if c[ax] > 0 else '-') + 'XYZ'[ax]
            depth_ok = abs(c[ax]) < 0.5
            report.setdefault(key, []).append((c.round(3).tolist(), depth_ok))
    counts = {k: len(v) for k, v in report.items()}
    concave = all(ok for v in report.values() for (_, ok) in v)
    ok = counts == EXPECTED_DIE and concave
    return ok, counts, report
