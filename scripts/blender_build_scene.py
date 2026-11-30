"""Build the editable Blender scene and its single-copy glTF proxy."""

import hashlib
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import bpy


PROXY_COLLECTION = "Collection_RenderProxy"
EDITABLE_COLLECTION = "Collection_EditableScene"
EDITABLE_LAYER = "EditableScene"
PROXY_LAYER = "RenderProxyVerification"


def metres(point):
    return tuple(component / 1000 for component in point)


def quaternion_wxyz(orientation):
    x, y, z, w = orientation
    length = math.hypot(x, y, z, w)
    return (w / length, x / length, y / length, z / length)


def identify(obj, scene_ir, entity_id):
    obj["sceneId"] = scene_ir["sceneId"]
    obj["revision"] = scene_ir["revision"]
    obj["entityId"] = entity_id


def mesh_object(name, vertices, faces, collection, scene_ir, entity_id):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    identify(obj, scene_ir, entity_id)
    return obj


def triangle_object(name, triangles, collection, scene_ir, entity_id):
    vertices = []
    indices = {}
    faces = []
    for triangle in triangles:
        face = []
        for point in triangle["verticesMm"]:
            vertex = metres(point)
            if vertex not in indices:
                indices[vertex] = len(vertices)
                vertices.append(vertex)
            face.append(indices[vertex])
        faces.append(face)
    return mesh_object(name, vertices, faces, collection, scene_ir, entity_id)


def box_object(name, spec, collection, scene_ir, entity_id):
    half = [component / 2000 for component in spec["sizeMm"]]
    vertices = [
        tuple(half[axis] if index & (1 << axis) else -half[axis] for axis in range(3))
        for index in range(8)
    ]
    faces = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4),
             (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    obj = mesh_object(name, vertices, faces, collection, scene_ir, entity_id)
    obj.location = metres(spec["positionMm"])
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = quaternion_wxyz(spec["orientationXyzw"])
    return obj


def camera_object(camera_spec, collections, scene_ir):
    entity_id = camera_spec["cameraId"]
    data = bpy.data.cameras.new(entity_id)
    data.type = "PERSP"
    data.sensor_fit = "VERTICAL"
    aperture = 2 * math.tan(math.radians(camera_spec["verticalFovDeg"]) / 2)
    # Blender limits focal length to at least 1 mm.
    data.sensor_height = max(data.sensor_height, aperture)
    data.lens = data.sensor_height / aperture
    data.clip_start = camera_spec["nearMm"] / 1000
    data.clip_end = camera_spec["farMm"] / 1000
    obj = bpy.data.objects.new(entity_id, data)
    for collection in collections:
        collection.objects.link(obj)
    obj.location = metres(camera_spec["positionMm"])
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = quaternion_wxyz(camera_spec["orientationXyzw"])
    obj.lock_location = obj.lock_rotation = obj.lock_scale = (True, True, True)
    obj.lock_rotation_w = obj.lock_rotations_4d = True
    identify(obj, scene_ir, entity_id)
    obj["cameraRevision"] = camera_spec["cameraRevision"]
    return obj


def build_scene(scene_ir, compiled, request):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene["sceneId"] = scene_ir["sceneId"]
    scene["revision"] = scene_ir["revision"]
    scene["geometryHash"] = compiled["geometryHash"]
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    profile = request["renderProfile"]
    scene.render.resolution_x = profile["width"]
    scene.render.resolution_y = profile["height"]
    scene.render.resolution_percentage = 100
    scene.render.pixel_aspect_x = scene.render.pixel_aspect_y = 1

    proxy = bpy.data.collections.new(PROXY_COLLECTION)
    editable = bpy.data.collections.new(EDITABLE_COLLECTION)
    scene.collection.children.link(proxy)
    scene.collection.children.link(editable)
    editable_layer = bpy.context.view_layer
    editable_layer.name = EDITABLE_LAYER
    editable_layer.layer_collection.children[PROXY_COLLECTION].exclude = True
    proxy_layer = scene.view_layers.new(PROXY_LAYER)
    proxy_layer.layer_collection.children[EDITABLE_COLLECTION].exclude = True
    proxy_layer.use = False

    by_entity = defaultdict(list)
    for triangle in compiled["triangles"]:
        by_entity[triangle["entityId"]].append(triangle)
    for entity_id, triangles in by_entity.items():
        triangle_object(f"Proxy {entity_id}", triangles, proxy, scene_ir, entity_id)
        if triangles[0]["faceTag"] == "slab":
            triangle_object(f"Slab {entity_id}", triangles, editable, scene_ir, entity_id)

    walls = {
        spec["entityId"]: triangle_object(f"Wall {spec['entityId']}", spec["triangles"],
                                         editable, scene_ir, spec["entityId"])
        for spec in compiled["blenderEditable"]["walls"]
    }
    for spec in compiled["blenderEditable"]["cutters"]:
        cutter = box_object(f"Cutter {spec['entityId']}", spec, editable, scene_ir, spec["entityId"])
        cutter["wallId"] = spec["wallId"]
        cutter["openingKind"] = spec["kind"]
        cutter.display_type = "WIRE"
        cutter.hide_render = True
        cutter.hide_set(True, view_layer=editable_layer)
        modifier = walls[spec["wallId"]].modifiers.new(f"Opening {spec['entityId']}", "BOOLEAN")
        modifier.operation = "DIFFERENCE"
        modifier.solver = "EXACT"
        modifier.object = cutter

    for spec in scene_ir["furnitureBoxes"]:
        box_object(spec["name"], spec, editable, scene_ir, spec["furnitureId"])

    cameras = {spec["cameraId"]: camera_object(spec, (editable, proxy), scene_ir)
               for spec in scene_ir["cameras"]}
    scene.camera = cameras[request["cameraId"]]
    return proxy, proxy_layer


def write_manifest(output, manifest_seed):
    artifacts = []
    for kind in manifest_seed["formats"]:
        filename = output / f"scene.{kind}"
        digest = hashlib.sha256()
        with filename.open("rb") as source:
            for block in iter(lambda: source.read(1024 * 1024), b""):
                digest.update(block)
        artifacts.append({
            "kind": kind,
            "assetId": f"{kind}-{manifest_seed['jobId']}",
            "sha256": digest.hexdigest(),
            "sizeBytes": filename.stat().st_size,
        })
    manifest = dict(manifest_seed, artifacts=artifacts)
    (output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


def write_sketchup_import_script(output_dir, scene_ir):
    """Generate a ready-to-run SketchUp Ruby script for one-click SU/D5 studio handoff."""
    scene_id = scene_ir.get("sceneId", "scene")
    revision = scene_ir.get("revision", 1)
    rb_code = f'''# 造境工作台（Design Workbench）SketchUp 一键导入脚本
# 场景：{scene_id} (rev {revision})
# 使用方法：在 SketchUp 菜单「窗口 -> Ruby 控制台」执行：
#   load "{(output_dir / "import_to_sketchup.rb").as_posix()}"
# 或直接将同目录下的 scene.obj / scene.fbx / scene.glb 拖入 SketchUp / D5 渲染器。

model = Sketchup.active_model
dir = File.dirname(__FILE__)
obj_path = File.join(dir, "scene.obj")
fbx_path = File.join(dir, "scene.fbx")
target = File.exist?(obj_path) ? obj_path : fbx_path

if File.exist?(target)
  model.start_operation("导入造境工作台 3D 场景 ({scene_id}@r{revision})", true)
  status = model.import(target, {{ :show_summary => false }})
  model.shadow_info["DisplayShadows"] = true
  model.active_view.zoom_extents
  model.commit_operation
  puts "[造境工作台] 导入完成：#{{target}} (status=#{{status}})"
else
  UI.messagebox("未找到 scene.obj 或 scene.fbx，请确认脚本与导出模型在同一目录。")
end
'''
    (output_dir / "import_to_sketchup.rb").write_text(rb_code, encoding="utf-8")


def main():
    input_path, output_dir = map(Path, sys.argv[sys.argv.index("--") + 1:])
    with input_path.open(encoding="utf-8") as source:
        payload = json.load(source)
    manifest = payload["manifest"]
    proxy, proxy_layer = build_scene(payload["scene"], payload["geometry"], manifest["request"])
    # Save with the editable view active before switching to the proxy for glTF / OBJ / FBX.
    if bpy.ops.wm.save_as_mainfile(filepath=str(output_dir / "scene.blend"), compress=False) != {"FINISHED"}:
        raise RuntimeError("Could not save the Blender scene")
    bpy.context.window.view_layer = proxy_layer
    for obj in proxy.objects:
        obj.select_set(True, view_layer=proxy_layer)
    if bpy.ops.export_scene.gltf(
        filepath=str(output_dir / "scene.glb"),
        check_existing=False,
        export_format="GLB",
        export_cameras=True,
        export_extras=True,
        export_animations=False,
        export_materials="NONE",
        export_yup=True,
        use_selection=True,
    ) != {"FINISHED"}:
        raise RuntimeError("Could not export the glTF proxy")

    # 扩展导出 Wavefront OBJ (+MTL) 供 SketchUp / 3ds Max / Rhino 无缝接力
    try:
        bpy.ops.wm.obj_export(
            filepath=str(output_dir / "scene.obj"),
            export_selected_objects=True,
            forward_axis="NEGATIVE_Z",
            up_axis="Y",
            global_scale=1.0,
            export_materials=True,
        )
    except Exception as exc:
        print(f"[warn] OBJ export skipped: {exc}", file=sys.stderr)

    # 扩展导出 Autodesk FBX 供 D5 渲染器 / 3ds Max / Unreal / SketchUp Pro 无缝接力
    try:
        bpy.ops.export_scene.fbx(
            filepath=str(output_dir / "scene.fbx"),
            use_selection=True,
            global_scale=1.0,
            axis_forward="-Z",
            axis_up="Y",
            mesh_smooth_type="FACE",
            add_leaf_bones=False,
        )
    except Exception as exc:
        print(f"[warn] FBX export skipped: {exc}", file=sys.stderr)

    # 生成 SketchUp 一键导入 Ruby 脚本
    write_sketchup_import_script(output_dir, payload["scene"])
    write_manifest(output_dir, manifest)


if __name__ == "__main__":
    main()
