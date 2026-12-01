"""Rollionaire asset pack builder.

Builds every asset from an empty scene, exports the four GLBs plus
manifest.json into client/public/assets/models/, verifies them, and renders
preview PNGs into tools/blender/previews/.

Full rebuild (from the project root, PowerShell):
  & "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe" -b --factory-startup -P tools/blender/build_assets.py

Options (after a literal `--`):
  --groups tokens,buildings,dice,props   only these groups (default: all)
  --assets token_pawn,die                only these assets (GLBs of incomplete groups are not written)
  --no-export / --no-render / --no-sheets
  --samples 64 --res 640                 preview quality
"""
import argparse
import importlib
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
sys.dont_write_bytecode = True   # keep tools/blender free of __pycache__

import bpy  # noqa: E402

import rl_common  # noqa: E402
import rl_export  # noqa: E402
import rl_render  # noqa: E402
import rl_tokens  # noqa: E402
import rl_tokens2  # noqa: E402
import rl_tokens3  # noqa: E402
import rl_buildings  # noqa: E402
import rl_dice  # noqa: E402
import rl_props  # noqa: E402

for _m in (rl_common, rl_export, rl_render, rl_tokens, rl_tokens2, rl_tokens3, rl_buildings,
           rl_dice, rl_props):
    importlib.reload(_m)

ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
MODELS = os.path.join(ROOT, 'client', 'public', 'assets', 'models')
PREVIEWS = os.path.join(HERE, 'previews')
TMP = os.path.join(HERE, '_tmp')

# group -> (file, export stages, triangle budget per asset)
# A GLB is written stage by stage: stage 1 is a normal export, every later stage
# is appended (rl_export.append_glb) so earlier nodes stay byte-for-byte unchanged.
GROUPS = [
    ('tokens', 'tokens.glb', [rl_tokens.BUILDERS, rl_tokens2.BUILDERS, rl_tokens3.BUILDERS], 12000),
    ('buildings', 'buildings.glb', [rl_buildings.BUILDERS], 3000),
    ('dice', 'dice.glb', [rl_dice.BUILDERS], 8000),
    ('props', 'props.glb', [rl_props.BUILDERS], 3000),
]
SIZE_LIMIT = 6 * 1024 * 1024


def all_builders(stages):
    return [b for stage in stages for b in stage]


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ap = argparse.ArgumentParser(prog='build_assets.py')
    ap.add_argument('--groups', default='')
    ap.add_argument('--assets', default='')
    ap.add_argument('--no-export', action='store_true')
    ap.add_argument('--no-render', action='store_true')
    ap.add_argument('--no-sheets', action='store_true')
    ap.add_argument('--samples', type=int, default=64)
    ap.add_argument('--res', type=int, default=640)
    return ap.parse_args(argv)


def log(*a):
    print('[rollionaire]', *a, flush=True)


def main():
    args = parse_args()
    groups = [g for g in GROUPS if not args.groups or g[0] in args.groups.split(',')]
    only = set(a for a in args.assets.split(',') if a)
    t_start = time.time()
    rl_common.reset_scene()
    for g in GROUPS:
        rl_common.collection(g[0])
    rl_common.collection(rl_common.WORK)

    built = {}
    over_budget = []
    for gname, fname, stages, budget in groups:
        builders = all_builders(stages)
        objs = []
        for name, fn in builders:
            if only and name not in only:
                continue
            t0 = time.time()
            obj = fn()
            assert obj.name == name, (obj.name, name)
            tris = rl_common.tri_count(obj)
            lo, hi = rl_common.bbox(obj)
            mats = [m.name for m in obj.data.materials]
            qa = rl_common.qa_mesh(obj)
            log('%-16s %6d tris  size %.3f x %.3f x %.3f (x,y,z Blender)  %s  %.1fs' % (
                name, tris, hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], ','.join(mats),
                time.time() - t0))
            log('%-16s parts %d (open %d)  inside-out %d  loose verts %d' % (
                '', qa['components'], qa['open'], qa['flipped'], qa['loose']))
            if qa['flipped'] or qa['loose']:
                log('WARNING: %s has inside-out parts or loose verts' % name)
            if tris > budget:
                over_budget.append((name, tris, budget))
            objs.append(obj)
        built[gname] = (fname, objs, len(objs) == len(builders))
    # leftovers in the work collection would be a bug
    leftovers = [o.name for o in rl_common.collection(rl_common.WORK).objects]
    if leftovers:
        log('WARNING: leftover work objects', leftovers)
    for (name, tris, budget) in over_budget:
        log('WARNING: %s has %d tris > budget %d' % (name, tris, budget))

    if not args.no_export:
        os.makedirs(MODELS, exist_ok=True)
        stages_of = {g[0]: g[2] for g in GROUPS}
        for gname, (fname, objs, complete) in built.items():
            if not complete:
                log('skip export of %s (partial build)' % fname)
                continue
            path = os.path.join(MODELS, fname)
            by_name = {o.name: o for o in objs}
            for k, stage in enumerate(stages_of[gname]):
                stage_objs = [by_name[n] for n, _ in stage]
                if k == 0:
                    rl_export.export_glb(stage_objs, path)
                    continue
                os.makedirs(TMP, exist_ok=True)
                part = os.path.join(TMP, '%s.stage%d.glb' % (gname, k + 1))
                rl_export.export_glb(stage_objs, part)
                rl_export.append_glb(path, part, path)
                os.remove(part)
                log('appended stage %d (%d nodes) to %s' % (k + 1, len(stage_objs), fname))
            log('exported %s (%d bytes)' % (path, os.path.getsize(path)))
        expected = {f: [n for n, _ in all_builders(s)] for (_, f, s, _) in GROUPS}
        files = [f for (_, f, _, _) in GROUPS]
        manifest, problems = rl_export.write_manifest(MODELS, files, expected)
        for p in problems:
            log('MANIFEST PROBLEM:', p)
        log('total GLB size %d bytes (limit %d)' % (manifest['totalSizeBytes'], SIZE_LIMIT))
        if manifest['totalSizeBytes'] > SIZE_LIMIT:
            log('WARNING: total size over limit')
        die_path = os.path.join(MODELS, 'dice.glb')
        if os.path.exists(die_path):
            ok, counts, _ = rl_export.verify_die(die_path)
            log('die face check (glTF axes -> pip count):', counts, 'OK' if ok else 'FAILED')

    if not args.no_render:
        os.makedirs(PREVIEWS, exist_ok=True)
        rl_render.setup_render(res=args.res, samples=args.samples)
        rl_render.build_studio()
        for gname, (fname, objs, complete) in built.items():
            paths = []
            for i, obj in enumerate(objs):
                label = obj.name
                lo = hi = None
                if 'PlayerColor' in obj.data.materials:
                    cname, chex = rl_render.PREVIEW_COLORS[i % len(rl_render.PREVIEW_COLORS)]
                    rl_render.tint_player_color(chex)
                    label = '%s  (%s)' % (obj.name, cname)
                if gname == 'tokens':
                    lo, hi = (-0.42, -0.42, 0.0), (0.42, 0.42, 1.0)
                p = os.path.join(PREVIEWS, '%s.png' % obj.name)
                t0 = time.time()
                hover = 0.35 if obj.name == 'cloud' else 0.0
                rl_render.render_asset(obj, p, label, lo=lo, hi=hi, hover=hover)
                log('rendered %s %.1fs' % (p, time.time() - t0))
                paths.append(p)
                rl_render.reset_player_color()
            if gname == 'tokens':
                for i, obj in enumerate(objs):
                    fr = rl_render.player_color_coverage(obj, TMP)
                    log('%-16s PlayerColor coverage (el 50, 4 azimuths): %s  min %.0f%%' % (
                        obj.name, ' '.join('%.0f%%' % (100 * f) for f in fr), 100 * min(fr)))
            if complete and paths and not args.no_sheets:
                sheet = os.path.join(PREVIEWS, '_sheet_%s.png' % gname)
                cols = 5 if len(paths) > 16 else (4 if len(paths) > 3 else len(paths))
                rl_render.contact_sheet(paths, sheet, cols=cols)
                log('contact sheet', sheet)
            if gname == 'tokens' and complete and not args.no_sheets:
                p = os.path.join(PREVIEWS, '_gameview_tokens.png')
                rl_render.render_lineup(objs, p, 'tokens from the in-game camera angle (50 deg)',
                                        cols=10, res=(2400, 960))
                log('game-view lineup', p)
        # whole set together at true relative scale (only when every group was built, and completely:
        # a `--groups tokens` build has no rocks, trees or buildings to put in the picture)
        if len(built) == len(GROUPS) and all(c for (_, _, c) in built.values()) and not args.no_sheets:
            by_name = {o.name: o for (_, objs, _) in built.values() for o in objs}
            order = ['rock', 'token_pawn', 'die', 'flag', 'token_robot', 'lamp',     # front row
                     'tree_pine', 'house', 'hotel', 'tree_round', 'cloud', 'bush']   # back row
            p = os.path.join(PREVIEWS, '_gameview_set.png')
            rl_render.render_lineup([by_name[n] for n in order], p,
                                    'whole set at true relative scale (50 deg camera)', cols=6,
                                    gap=0.35, hover={'cloud': 0.9}, res=(1600, 900))
            log('game-view set', p)
    if os.path.isdir(TMP):
        try:
            os.rmdir(TMP)
        except OSError:
            pass
    log('done in %.1fs' % (time.time() - t_start))


if __name__ == '__main__':
    main()
