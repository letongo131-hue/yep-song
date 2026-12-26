"""Renders the boats, waves, podium and finish line used on the audience screen.

Needs Python 3.13 with `pip install bpy pillow`, and Phudu ExtraBold as a .ttf for the podium numbers.
Run: python tools/render_art.py FONT.ttf OUT_DIR [name ...]     (PNG with transparency; convert to WebP afterwards)
"""
import math, random, sys
import bpy
from mathutils import Vector, noise

FONT, OUT, ONLY = sys.argv[1], sys.argv[2], sys.argv[3:]
S = float(__import__("os").environ.get("ART_QUALITY", 1))  # 0.2 for a quick draft


def rgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


GOLD, WHITE = "#F2B65A", "#F7FBFF"
GOLD_METAL, GOLD_GLOW = 0.72, 0.20


def reset(w, h, ortho, centre, samples=72, tilt=0.0, turn=0.0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = max(8, int(samples * S))
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 6
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("w"); sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background") or world.node_tree.nodes.new("ShaderNodeBackground")
    bg.inputs[0].default_value = rgb("#3C78C8"); bg.inputs[1].default_value = 0.42
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"; cam.data.ortho_scale = ortho
    d = Vector((math.sin(turn) * math.cos(tilt), -math.cos(turn) * math.cos(tilt), math.sin(tilt))) * 20
    cam.location = Vector(centre) + d
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(cam); sc.camera = cam
    sun((0.75, 0.9, -0.95), 3.1, "#FFFFFF", 0.25)
    sun((-0.9, -0.55, -0.35), 3.4, "#6FB6FF", 0.1)
    sun((-0.3, 0.8, 0.5), 0.5, "#FFD9A0", 0.6)
    return sc


def sun(direction, strength, colour, angle):
    l = bpy.data.lights.new("sun", "SUN"); l.energy = strength; l.color = rgb(colour)[:3]; l.angle = angle
    o = bpy.data.objects.new("sun", l); o.rotation_euler = Vector(direction).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(o)


def shoot(sc, name):
    sc.render.filepath = f"{OUT}/{name}.png"
    bpy.ops.render.render(write_still=True)
    print("made", name, flush=True)


# ---------- materials ----------
def principled(name, colour, metallic=0.0, rough=0.35, coat=0.0, emit=0.0, sheen=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = rgb(colour); b.inputs["Metallic"].default_value = metallic; b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat; b.inputs["Sheen Weight"].default_value = sheen
    if emit:
        b.inputs["Emission Color"].default_value = rgb(colour); b.inputs["Emission Strength"].default_value = emit
    return m, b


gold = lambda: principled("gold", GOLD, GOLD_METAL, 0.24, 0.4, GOLD_GLOW)[0]


def silk(name, stops, streaks=26.0, across="Y", glow=0.10, alpha_edge=None):
    """Satin with fine threads, coloured along the V of the surface like the ribbons on the invitation."""
    m, b = principled(name, WHITE, 0.0, 0.34, 0.25, 0.0, 0.3)
    nt = m.node_tree; new = nt.nodes.new; link = nt.links.new
    uv = new("ShaderNodeUVMap"); sep = new("ShaderNodeSeparateXYZ"); link(uv.outputs[0], sep.inputs[0])
    ramp = new("ShaderNodeValToRGB"); link(sep.outputs[across], ramp.inputs[0])
    while len(ramp.color_ramp.elements) < len(stops): ramp.color_ramp.elements.new(0.5)
    for e, (p, c) in zip(ramp.color_ramp.elements, stops): e.position = p; e.color = rgb(c)
    mp = new("ShaderNodeMapping"); link(uv.outputs[0], mp.inputs[0])
    mp.inputs["Scale"].default_value = (1.6, streaks, 1) if across == "Y" else (streaks, 1.6, 1)
    n = new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = 2.2; n.inputs["Detail"].default_value = 5; link(mp.outputs[0], n.inputs[0])
    mix = new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "SOFT_LIGHT"; mix.inputs[0].default_value = 0.75
    col = [s for s in mix.inputs if s.type == "RGBA"]
    link(ramp.outputs[0], col[0]); link(n.outputs[0], col[1])
    out = next(s for s in mix.outputs if s.type == "RGBA")
    link(out, b.inputs["Base Color"]); link(out, b.inputs["Emission Color"]); b.inputs["Emission Strength"].default_value = glow
    bump = new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.16; bump.inputs["Distance"].default_value = 0.04
    link(n.outputs[0], bump.inputs["Height"]); link(bump.outputs[0], b.inputs["Normal"])
    b.inputs["Transmission Weight"].default_value = 0.0
    if alpha_edge:
        r2 = new("ShaderNodeValToRGB"); link(sep.outputs[across], r2.inputs[0])
        while len(r2.color_ramp.elements) < len(alpha_edge): r2.color_ramp.elements.new(0.5)
        for e, (p, a) in zip(r2.color_ramp.elements, alpha_edge): e.position = p; e.color = (a, a, a, 1)
        link(r2.outputs[0], b.inputs["Alpha"])
    return m


# ---------- shapes ----------
def sheet(name, f, nu, nv, mat, thick=0.0):
    """Mesh from f(u, v) -> xyz with matching UVs."""
    verts = [f(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
    faces = [(j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i) for j in range(nv) for i in range(nu)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    layer = me.uv_layers.new(name="UVMap")
    for p in me.polygons:
        p.use_smooth = True
        for li in p.loop_indices:
            k = me.loops[li].vertex_index; layer.data[li].uv = ((k % (nu + 1)) / nu, (k // (nu + 1)) / nv)
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    if thick:
        s = o.modifiers.new("t", "SOLIDIFY"); s.thickness = thick
    return o


def tube(pts, r, mat, taper=None):
    c = bpy.data.curves.new("tube", "CURVE"); c.dimensions = "3D"; c.bevel_depth = r; c.bevel_resolution = 5; c.use_fill_caps = True
    s = c.splines.new("POLY"); s.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        s.points[i].co = (*p, 1); s.points[i].radius = taper(i / (len(pts) - 1)) if taper else 1
    c.materials.append(mat); o = bpy.data.objects.new("tube", c); bpy.context.scene.collection.objects.link(o); return o


def ball(at, r, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=r, location=at)
    o = bpy.context.object; o.data.materials.append(mat); bpy.ops.object.shade_smooth(); return o


def box(size, at, mat, bevel=0.08):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    o = bpy.context.object; o.scale = size; bpy.ops.object.transform_apply(location=False, scale=True)
    b = o.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = 5
    o.data.materials.append(mat); bpy.ops.object.shade_smooth(); return o


mixv = lambda a, b, t: tuple(x + (y - x) * t for x, y in zip(a, b))


# ---------- boat ----------
SAILS = {
    "azure": [(0, "#0B4FC4"), (0.35, "#2F8DF2"), (0.7, "#8CCBFF"), (1, "#F2FAFF")],
    "royal": [(0, "#0A1E7A"), (0.4, "#1C46D8"), (0.75, "#4F86FF"), (1, "#BFD8FF")],
    "aqua": [(0, "#06658F"), (0.4, "#16A7CF"), (0.75, "#7FE3F2"), (1, "#F0FFFF")],
    "violet": [(0, "#33208F"), (0.4, "#5B49DB"), (0.75, "#9FA0FF"), (1, "#E9E8FF")],
    "gold": [(0, "#C4741A"), (0.4, "#F5A93C"), (0.75, "#FFD98F"), (1, "#FFF8E6")],
}


def boat(tint):
    sc = reset(900, 860, 6.75, (-0.18, 0, 2.02), 96, math.radians(9), math.radians(-20))
    L = 4.7
    beam = lambda s: 0.80 * (math.sin(math.pi * min(1, s * 0.80 + 0.205)) ** 0.75) * (1 - max(0, s - 0.55) ** 2 * 3.0)
    sheer = lambda s: 0.62 + 0.62 * (abs(s - 0.42) / 0.58) ** 2.4 + (0.18 * max(0, 0.18 - s) / 0.18)
    keel = lambda s: -0.26 + 1.25 * max(0, (s - 0.52) / 0.48) ** 2.6 + 0.5 * max(0, (0.22 - s) / 0.22) ** 2
    X = lambda s: -L * 0.47 + L * s + 0.0

    def hull(u, v):
        a = (v - 0.5) * math.pi; b = max(0.0, beam(u)); k = keel(u); z = sheer(u)
        return (X(u) + 0.24 * max(0, u - 0.6) * (1 - abs(math.cos(a))) * 0, b * math.sin(a) if abs(math.sin(a)) < 1 else b * math.sin(a), z - (z - k) * abs(math.cos(a)) ** 0.62)
    m, b = principled("hull", WHITE, 0.0, 0.18, 1.0)
    nt = m.node_tree; geo = nt.nodes.new("ShaderNodeNewGeometry"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); r = nt.nodes.new("ShaderNodeValToRGB"); mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs[1].default_value = -0.3; mr.inputs[2].default_value = 1.1
    nt.links.new(geo.outputs["Position"], sep.inputs[0]); nt.links.new(sep.outputs["Z"], mr.inputs[0]); nt.links.new(mr.outputs[0], r.inputs[0]); nt.links.new(r.outputs[0], b.inputs["Base Color"])
    e = r.color_ramp.elements; e[0].position = 0.1; e[0].color = rgb(SAILS[tint][0][1]); e[1].position = 0.52; e[1].color = rgb("#FFFFFF")
    x = e.new(0.33); x.color = rgb(SAILS[tint][1][1]); x = e.new(0.40); x.color = rgb("#EAF4FF")
    sheet("hull", hull, 80, 40, m, 0.05)
    def stern(u, v):
        a, b = hull(0.0, u), (X(0), 0, sheer(0) - 0.25)
        return mixv(a, b, v)
    sheet("stern", stern, 40, 4, m, 0.03)
    deck, _ = principled("deck", "#7A4A22", 0, 0.5, 0.4)
    sheet("deck", lambda u, v: (X(0.03 + u * 0.93), beam(0.03 + u * 0.93) * (v * 2 - 1) * 0.97, sheer(0.03 + u * 0.93) - 0.13), 60, 8, deck)
    for side in (-1, 1): tube([(X(i / 60), side * beam(i / 60), sheer(i / 60) + 0.01) for i in range(61)], 0.042, gold())
    bow = (X(1), 0, sheer(1))
    tube([bow, (bow[0] + 0.26, 0, bow[2] + 0.24), (bow[0] + 0.34, 0, bow[2] + 0.50), (bow[0] + 0.20, 0, bow[2] + 0.62), (bow[0] + 0.10, 0, bow[2] + 0.50)], 0.05, gold(), lambda t: 1.25 - 0.6 * t)
    tube([(0.18, 0, 0.4), (0.18, 0, 4.75)], 0.055, gold(), lambda t: 1.2 - 0.55 * t)
    tube([(0.18, 0, 1.02), (-2.05, -0.42, 1.16)], 0.036, gold())

    fold = lambda u, v, k: 0.055 * math.sin(v * 15 + u * 5 + k) * u + 0.03 * math.sin(v * 31 - u * 8 + k)
    def main(u, v):
        top, foot = 4.62, 1.08
        z = foot + (top - foot) * v
        chord = 2.32 * (1 - v ** 1.55) + 0.05
        belly = 0.78 * math.sin(math.pi * min(1, u ** 0.72)) * math.sin(math.pi * (0.10 + 0.86 * v) ) ** 0.8
        return (0.16 - chord * u, -0.05 - 0.42 * u * (1 - v) - belly + fold(u, v, 0.4), z + 0.16 * u * (1 - v) - 0.16 * math.sin(math.pi * u) * (1 - v))
    sheet("main", main, 90, 90, silk("main", SAILS[tint], 22, "Y", 0.16))
    light = [(0, SAILS[tint][2][1]), (0.6, "#F4FAFF"), (1, "#FFFFFF")]
    def jib(u, v):
        foot = mixv((0.42, -0.25, 1.05), (bow[0] + 0.12, 0, 1.52), u); head = (0.24, 0, 4.15)
        p = mixv(foot, head, v); b2 = math.sin(math.pi * u) * math.sin(math.pi * (0.12 + 0.8 * v))
        return (p[0] + 0.10 * b2, p[1] - 0.62 * b2 + fold(u, v, 2) * (1 - v), p[2] - 0.12 * math.sin(math.pi * u) * (1 - v))
    sheet("jib", jib, 70, 80, silk("jib", light, 20, "Y", 0.20))
    def streamer(u, v):
        w = 0.19 * (1 - u * 0.75)
        return (0.18 - 1.75 * u, -0.25 * math.sin(u * 7) * u, 4.72 + 0.17 * math.sin(u * 8.5) * (0.3 + u) + (v - 0.5) * 2 * w)
    sheet("streamer", streamer, 80, 6, silk("streamer", [(0, "#FFC66E"), (1, "#FFF1D2")], 8, "Y", 0.3))
    ball((0.18, 0, 4.80), 0.085, gold())
    # stern lantern
    p = (X(0.02), 0, sheer(0.02))
    tube([p, (p[0] - 0.10, 0, p[2] + 0.5), (p[0] - 0.36, 0, p[2] + 0.62), (p[0] - 0.46, 0, p[2] + 0.50)], 0.034, gold())
    o = ball((p[0] - 0.46, 0, p[2] + 0.22), 0.20, principled("lamp", "#FFB347", 0, 0.4, 0, 2.6)[0]); o.scale.z = 1.18
    for dz in (0.44, 0.0): box((0.20, 0.20, 0.055), (p[0] - 0.46, 0, p[2] + dz), gold(), 0.02)
    l = bpy.data.lights.new("lamp", "POINT"); l.energy = 45; l.color = (1, 0.62, 0.25); l.shadow_soft_size = 0.2
    lo = bpy.data.objects.new("lamp", l); lo.location = (p[0] - 0.1, -0.7, p[2] + 0.35); sc.collection.objects.link(lo)
    # pearls along the near side, as on the invitation
    pearl = principled("pearl", "#EAF6FF", 0, 0.08, 1, 0.25)[0]
    for i in range(9):
        s = 0.16 + i * 0.085; ball((X(s), -beam(s) * 0.985 - 0.035, sheer(s) - 0.20), 0.058, pearl)
    shoot(sc, f"boat-{tint}")


# ---------- waves ----------
SEA = [(0, "#061F66"), (0.28, "#0E49B8"), (0.52, "#2C8AF0"), (0.74, "#9AD2FF"), (0.9, "#FFFFFF"), (1, "#FFF6E4")]
SEA2 = [(0, "#0A2F8C"), (0.4, "#1765DA"), (0.7, "#5CB0FF"), (1, "#E8F6FF")]


def bez(pts, t):
    pts = [Vector(p) for p in pts]
    while len(pts) > 1: pts = [a.lerp(b, t) for a, b in zip(pts, pts[1:])]
    return pts[0]


def wave(size):
    """A breaking wave of pleated silk. The boat rides just in front of the crest."""
    k = {1: 0.42, 2: 0.72, 3: 1.0}[size]
    sc = reset(1000, 640, 10.6, (-1.1, 0, 2.95), 80, math.radians(4))
    random.seed(size * 5)
    def body(shift, high, reach, depth, curl, phase):
        crest = [(-6.6 + shift, 0, 0.1), (-3.6 + shift, 0, 0.35), (-1.9 + shift, 0, 3.0 * high), (0.0 + shift, 0, 6.4 * high), (2.2 * reach + shift, 0, 7.0 * high), (4.6 * reach + shift, 0, 4.9 * high), (3.3 * reach + shift, 0, (2.5 - curl) * high), (2.1 * reach + shift, 0, (3.3 - curl) * high)]
        base = [(-6.7 + shift, 0, -0.15), (-4.0 + shift, 0, -0.2), (-1.5 + shift, 0, -0.1), (0.7 + shift, 0, 0.0), (1.5 + shift, 0, 0.5 * high), (0.2 + shift, 0, 2.6 * high), (0.9 * reach + shift, 0, 4.6 * high), (2.0 * reach + shift, 0, (3.5 - curl) * high)]
        def f(u, v):
            a, b = bez(base, u), bez(crest, u)
            p = a.lerp(b, v)
            pleat = math.sin(v * 24 + u * 9 + phase) * 0.09 + math.sin(v * 53 - u * 14 + phase * 2) * 0.035
            n = noise.noise(Vector((u * 5, v * 3, phase)))
            return (p.x + n * 0.10, depth - 1.1 * math.sin(math.pi * v) + pleat * (0.35 + math.sin(math.pi * u)) + 0.3 * n, p.z + 0.05 * n)
        return f
    sheet("back", body(-0.5, k * 0.92, 0.95, 1.2, 0.2, 1.3), 170, 130, silk("back", SEA2, 34, "Y", 0.12))
    sheet("mid", body(0, k, 1.0, 0.2, 0.6, 0.2), 170, 130, silk("mid", SEA, 30, "Y", 0.14))
    sheet("front", body(-1.3, k * 0.52, 0.8, -1.0, 0.3, 2.2), 150, 100, silk("front", SEA, 24, "Y", 0.14))
    pearl = principled("pearl", "#DDF1FF", 0, 0.05, 1, 0.35)[0]; spark = principled("spark", "#FFE2AE", 0, 0.3, 0, 3.0)[0]
    for i in range(int(26 * k) + 6):
        t = random.uniform(0.35, 1.0); c = bez([(-3.6, 0, 0.5), (-1.9, 0, 3.0 * k), (0, 0, 6.4 * k), (2.6, 0, 6.4 * k), (3.6, 0, 3.2 * k)], t)
        a = random.uniform(0, math.tau); r = random.uniform(0.1, 0.75) * (0.6 + k * 0.6)
        ball((min(3.9, c.x + math.cos(a) * r), -1.4, max(0.1, c.z * 0.92 + math.sin(a) * r)), random.choice([0.035, 0.05, 0.05, 0.075, 0.11]), spark if i % 4 == 0 else pearl)
    shoot(sc, f"wave-{size}")


def swell(name, amp, phase, stops, seed):
    """A strip of water that repeats exactly every 8 units, so it can slide forever."""
    P = 8.0
    sc = reset(1600, 300, P, (0, 0, 0.02), 64)
    w = math.tau / P
    def f(u, v):
        x = -P * 0.9 + P * 1.8 * u
        top = 0.30 + amp * math.sin(w * x * 2 + phase) + amp * 0.5 * math.sin(w * x * 3 + phase * 2.1) + amp * 0.3 * math.sin(w * x * 5 + 1)
        z = -0.95 + (top + 0.95) * v
        pleat = 0.13 * math.sin(v * 13 + 1.6 * math.sin(w * x * 2 + phase) + seed) + 0.05 * math.sin(v * 29 + 1.8 * math.sin(w * x * 3) + seed)
        return (x, -0.7 * v * (1 - v) + pleat, z)
    m = silk(name, stops, 20, "Y", 0.10, [(0, 0.0), (0.45, 0.75), (0.7, 1)])
    # threads must repeat too: stretch them completely along the strip
    for n in m.node_tree.nodes:
        if n.type == "MAPPING": n.inputs["Scale"].default_value = (0.0, 16, 1)
    sheet(name, f, 300, 60, m)
    shoot(sc, name)


# ---------- podium ----------
HEIGHTS = {1: 37, 2: 30, 3: 24, 4: 18, 5: 14}  # in the page's units; every step is 29 wide


def bright_gold():
    """The podium and finish line face the camera flat on, so their gold needs less reflection and more colour."""
    global GOLD, GOLD_METAL, GOLD_GLOW
    GOLD, GOLD_METAL, GOLD_GLOW = "#FFB83D", 0.35, 0.30


def step(place):
    bright_gold()
    H, W = HEIGHTS[place] / 10, 2.9
    tilt = math.radians(9)
    vis = H * math.cos(tilt) + 1.6 * math.sin(tilt) + 0.18
    sc = reset(640, int(640 * vis / 3.1), max(3.1, vis), (0, 0, H / 2), 80, tilt)
    sc.world.node_tree.nodes.get("Background").inputs[1].default_value = 0.6
    glass, b = principled("glass", "#0B3FA8", 0.0, 0.12, 1.0)
    nt = glass.node_tree; geo = nt.nodes.new("ShaderNodeNewGeometry"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); mr = nt.nodes.new("ShaderNodeMapRange"); r = nt.nodes.new("ShaderNodeValToRGB")
    mr.inputs[2].default_value = H; nt.links.new(geo.outputs["Position"], sep.inputs[0]); nt.links.new(sep.outputs["Z"], mr.inputs[0]); nt.links.new(mr.outputs[0], r.inputs[0]); nt.links.new(r.outputs[0], b.inputs["Base Color"])
    e = r.color_ramp.elements; e[0].color = rgb("#04103A"); e[1].color = rgb("#2D86F0" if place > 1 else "#3E9BFF"); x = e.new(0.6); x.color = rgb("#0F4CC0")
    nt.links.new(r.outputs[0], b.inputs["Emission Color"]); b.inputs["Emission Strength"].default_value = 0.12
    box((W, 1.5, H), (0, 0, H / 2), glass, 0.09)
    box((W + 0.10, 1.62, 0.13), (0, 0, H - 0.035), gold(), 0.05)
    box((W + 0.06, 1.58, 0.09), (0, 0, 0.05), gold(), 0.03)
    # a silk swag under the lip
    drop = min(0.62, H * 0.2)
    def swag(u, v):
        x = (u - 0.5) * W * 0.985; sag = 1 - (2 * u - 1) ** 2
        return (x, -0.80 - 0.13 * math.sin(math.pi * v) - 0.035 * math.sin(v * 22 + sag * 2), H - 0.12 - v * (0.10 + drop * sag))
    sheet("swag", swag, 90, 40, silk("swag", [(0, "#FFFFFF"), (0.45, "#BFE1FF"), (0.8, "#4FA2FF"), (1, "#EAF6FF")] if place > 1 else [(0, "#FFFDF4"), (0.5, "#FFDFA0"), (0.85, "#F2A93C"), (1, "#FFF3D6")], 14, "Y", 0.12))
    font = bpy.data.fonts.load(FONT)
    c = bpy.data.curves.new("n", "FONT"); c.body = str(place); c.font = font; c.align_x = "CENTER"; c.extrude = 0.05; c.bevel_depth = 0.022; c.bevel_resolution = 4
    c.size = min(1.75, (H - drop - 0.25) * 1.18); c.materials.append(gold())
    t = bpy.data.objects.new("n", c); t.rotation_euler.x = math.pi / 2; sc.collection.objects.link(t)
    bpy.context.view_layer.update()
    low, high = min(v[1] for v in t.bound_box), max(v[1] for v in t.bound_box)
    t.location = (0, -0.80, (H - 0.12 - drop) / 2 - (low + high) / 2 + 0.03)
    shoot(sc, f"step-{place}")


def finish():
    """A chequered silk line across the water with a lantern post at each end."""
    bright_gold()
    sc = reset(300, 1500, 15.0, (0, 0, 7.5), 80)
    m, b = principled("flag", WHITE, 0, 0.35, 0.3, 0.0, 0.3)
    nt = m.node_tree; uv = nt.nodes.new("ShaderNodeUVMap"); mp = nt.nodes.new("ShaderNodeMapping"); ch = nt.nodes.new("ShaderNodeTexChecker")
    mp.inputs["Scale"].default_value = (3, 24, 1); ch.inputs["Scale"].default_value = 1.0; ch.inputs["Color1"].default_value = rgb("#FFFFFF"); ch.inputs["Color2"].default_value = rgb("#0A2A86")
    nt.links.new(uv.outputs[0], mp.inputs[0]); nt.links.new(mp.outputs[0], ch.inputs["Vector"]); nt.links.new(ch.outputs[0], b.inputs["Base Color"])
    nt.links.new(ch.outputs[0], b.inputs["Emission Color"]); b.inputs["Emission Strength"].default_value = 0.12
    sheet("flag", lambda u, v: ((u - 0.5) * 1.7 + 0.10 * math.sin(v * 21), 0.16 * math.sin(v * 34 + u * 3), 0.8 + v * 12.2), 24, 300, m)
    lamp = principled("lamp", "#FF9226", 0, 0.35, 0.6, 0.9)[0]
    for z in (0.75, 13.05):
        box((2.1, 0.5, 0.16), (0, 0, z), gold(), 0.05)
        ball((0, -0.4, z + (0.62 if z > 5 else -0.42)), 0.40 if z > 5 else 0.22, lamp)
    shoot(sc, "finish")


JOBS = {**{f"boat-{t}": (lambda t=t: boat(t)) for t in SAILS}, **{f"wave-{i}": (lambda i=i: wave(i)) for i in (1, 2, 3)},
        "swell-a": lambda: swell("swell-a", 0.13, 0.4, [(0, "#04143F"), (0.4, "#0B3FA8"), (0.75, "#3C97F5"), (0.93, "#D8EFFF"), (1, "#FFFFFF")], 0.5),
        "swell-b": lambda: swell("swell-b", 0.10, 2.2, [(0, "#04103A"), (0.5, "#0A2F8C"), (0.85, "#1B66D6"), (1, "#7FC0FF")], 2.0),
        **{f"step-{i}": (lambda i=i: step(i)) for i in range(1, 6)}, "finish": finish}
for name, job in JOBS.items():
    if not ONLY or name in ONLY: job()
