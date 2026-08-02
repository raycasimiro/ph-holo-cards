import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

interface PhotoMeshProps {
  /** .glb supplying the displaced geometry and its UVs. */
  src: string;
  /** Photo to drape over it. Must match the framing the UVs were authored for. */
  texture: string;
  /** Camera excursion in world units. This is the whole strength of the effect. */
  strength: number;
  /** Overscan, so the mesh's own edges never swing into frame. */
  zoom: number;
  onAspect: (aspect: number) => void;
}

interface SpatialMeshProps {
  src?: string;
  texture?: string;
  strength?: number;
  zoom?: number;
  className?: string;
}

/**
 * A Facebook-style 3D photo: real displaced geometry with the photo baked on as
 * an unlit texture, and a camera that moves. The parallax is genuine projection
 * of actual depth rather than a UV trick, so silhouettes hold together instead
 * of smearing — the mesh already carries the interpolated foreground/background
 * separation, which is the part a single depth map can't reconstruct.
 */
function PhotoMesh({
  src,
  texture,
  strength,
  zoom,
  onAspect,
}: PhotoMeshProps) {
  const gltf = useLoader(GLTFLoader, src);
  const colorMap = useLoader(THREE.TextureLoader, texture);
  const offset = useRef<THREE.Vector2>(new THREE.Vector2());
  const target = useRef<THREE.Vector2>(new THREE.Vector2());

  // Grazing angles are the norm once the camera starts moving over displaced
  // geometry, which is exactly where anisotropic filtering pays off.
  const maxAnisotropy = useThree((state) =>
    state.gl.capabilities.getMaxAnisotropy(),
  );

  // glTF puts the UV origin at top-left, so GLTFLoader would have loaded the
  // embedded texture with flipY off. TextureLoader defaults it *on*, which would
  // render the photo upside down against these UVs.
  if (
    colorMap.flipY ||
    colorMap.colorSpace !== THREE.SRGBColorSpace ||
    colorMap.anisotropy !== maxAnisotropy
  ) {
    colorMap.flipY = false;
    colorMap.colorSpace = THREE.SRGBColorSpace;
    colorMap.anisotropy = maxAnisotropy;
    colorMap.needsUpdate = true;
  }

  const frame = useMemo(() => {
    const mesh = gltf.scene.getObjectByProperty("isMesh", true) as
      | THREE.Mesh
      | undefined;

    if (!mesh) {
      throw new Error(`${src} contains no mesh`);
    }

    const geometry = mesh.geometry;

    geometry.computeBoundingBox();

    const bounds = geometry.boundingBox;

    if (!bounds) {
      throw new Error(`${src} has no computable bounds`);
    }

    // Blender exports Z-up, so glTF's Y-up conversion leaves this grid lying
    // flat: local X is the photo's width, local Z its height, and local Y the
    // depth relief. Rotating +90° about X stands it up facing the camera, which
    // also lands +Y (the foreground) on +Z, toward the viewer.
    const center = bounds.getCenter(new THREE.Vector3());

    return {
      geometry,
      width: bounds.max.x - bounds.min.x,
      height: bounds.max.z - bounds.min.z,
      position: [-center.x, center.z, -center.y] as [number, number, number],
    };
  }, [gltf, src]);

  useEffect(() => {
    onAspect(frame.width / frame.height);
  }, [onAspect, frame.width, frame.height]);

  useFrame((state, delta) => {
    const { pointer, clock } = state;
    const camera = state.camera as THREE.PerspectiveCamera;

    // Idle drift, so the photo reads as dimensional before it's touched. The
    // pointer takes over as it leaves centre.
    const time = clock.elapsedTime;
    const engaged = Math.min(1, pointer.length() * 1.6);

    target.current.set(
      THREE.MathUtils.lerp(Math.sin(time * 0.35), pointer.x, engaged),
      THREE.MathUtils.lerp(Math.cos(time * 0.27) * 0.6, pointer.y, engaged),
    );

    // Exponential damping, so the feel is identical at 60Hz and 120Hz
    offset.current.lerp(target.current, 1 - Math.exp(-5 * delta));

    // Pull back far enough to contain the photo, then divide by zoom to overscan
    const halfFov = THREE.MathUtils.degToRad(camera.fov) / 2;
    const fitHeight = frame.height / 2 / Math.tan(halfFov);
    const fitWidth = frame.width / 2 / (Math.tan(halfFov) * camera.aspect);
    const distance = Math.max(fitHeight, fitWidth) / zoom;

    camera.position.set(
      offset.current.x * strength,
      offset.current.y * strength,
      distance,
    );

    // Re-aiming at the centre is what turns a camera slide into parallax: the
    // frame stays put while the depth inside it shears.
    camera.lookAt(0, 0, 0);
  });

  return (
    <mesh
      geometry={frame.geometry}
      rotation={[Math.PI / 2, 0, 0]}
      position={frame.position}
    >
      {/* The glTF's own material is ignored: it is pbrMetallicRoughness, which
          renders black without lights, and now carries a 0.8 grey baseColorFactor
          that would dim the photo. A photo is already lit, so unlit + white
          reproduces it exactly. */}
      <meshBasicMaterial
        map={colorMap}
        side={THREE.DoubleSide}
        toneMapped={false}
      />
    </mesh>
  );
}

export function SpatialMesh({
  src = "/images/cat-mesh.glb",
  texture = "/images/cat.jpeg",
  strength = 0.15,
  zoom = 1.12,
  className = "",
}: SpatialMeshProps) {
  const [aspect, setAspect] = useState<number | null>(null);

  return (
    <div
      className={`spatial-mesh ${className}`}
      // Matching the frame to the photo keeps the mesh edges outside the canvas
      style={aspect === null ? undefined : { aspectRatio: aspect }}
    >
      <Canvas flat dpr={[1, 2]} camera={{ fov: 40, position: [0, 0, 2] }}>
        <PhotoMesh
          src={src}
          texture={texture}
          strength={strength}
          zoom={zoom}
          onAspect={setAspect}
        />
      </Canvas>
    </div>
  );
}
