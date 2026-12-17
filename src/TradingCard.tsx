import type { ThreeEvent } from "@react-three/fiber";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import * as easing from "maath/easing";
import { RoundedPlaneGeometry } from "maath/geometry";
import type { RefObject } from "react";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { cardModelLoader } from "./cardModelLoader";
import {
  CARD_DEFAULTS,
  CARD_HEIGHT,
  CARD_RADIUS,
  CARD_WIDTH,
  NO_MASK,
  cardCameraDistance,
  frameDelta,
} from "./cardMetrics";
import FRAME_FRAGMENT from "./shaders/Frame.fragment.glsl";
import FRAME_VERTEX from "./shaders/Frame.vertex.glsl";
import PHOTO_FRAGMENT from "./shaders/Photo.fragment.glsl";
import PHOTO_VERTEX from "./shaders/Photo.vertex.glsl";
import { prepareFrameTextures, preparePhotoTextures } from "./cardTextures";

const CARD_DEFINES = {
  CARD_W: (CARD_WIDTH / CARD_HEIGHT).toFixed(8),
} as const;

const PLANE_CLEARANCE = 0.005;
const FRAME_CLEARANCE = 0.002;

interface CardPointer {
  pointer: THREE.Vector2;
  hover: number;
  camera: THREE.Vector3;
}

interface PhotoLayerProps {
  open: boolean;
  settle: number;
  src: string;
  texture: string;
  mask?: string;
  relief: number;
  overscan: number;
  holo: number;
  glareStrength: number;
  glareSpread: number;
  foilBandPeriod: number;
  foilBandContrast: number;
  cardPointer: CardPointer;
}

interface CardFrameProps {
  open: boolean;
  settle: number;
  frame: string;
  frameMask?: string;
  holo: number;
  glareStrength: number;
  glareSpread: number;
  foilBandPeriod: number;
  foilBandContrast: number;
  cardPointer: CardPointer;
}

interface TradingCardProps {
  src?: string;
  texture?: string;
  mask?: string;
  frame?: string;
  frameMask?: string;
  relief?: number;
  overscan?: number;
  holo?: number;
  frameHolo?: number;
  glareStrength?: number;
  glareSpread?: number;
  foilBandPeriod?: number;
  foilBandContrast?: number;
  maxTilt?: number;
  className?: string;
}

type CardProps = Required<
  Omit<TradingCardProps, "className" | "mask" | "frameMask">
> &
  Pick<TradingCardProps, "mask" | "frameMask"> & {
    open?: boolean;
    settle?: number;
    tiltTargetRef?: RefObject<HTMLElement | null>;
    zoomSourceRef?: RefObject<number>;
    panSourceRef?: RefObject<{ x: number; y: number }>;
  };

const CARD_GEOMETRY = new RoundedPlaneGeometry(
  CARD_WIDTH,
  CARD_HEIGHT,
  CARD_RADIUS,
);

const CARD_STENCIL_REF = 1;

let windowMaterial: THREE.MeshBasicMaterial | null = null;
let photoMaterial: THREE.ShaderMaterial | null = null;
let frameMaterial: THREE.ShaderMaterial | null = null;

function sharedWindowMaterial() {
  windowMaterial ??= new THREE.MeshBasicMaterial({
    color: 0x000000,
    depthWrite: false,
    stencilWrite: true,
    stencilRef: CARD_STENCIL_REF,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  });
  return windowMaterial;
}

function sharedPhotoMaterial() {
  photoMaterial ??= new THREE.ShaderMaterial({
    uniforms: {
      uPhoto: { value: null },
      uMask: { value: null },
      uMaskFit: { value: new THREE.Vector2(1, 1) },
      uPointer: { value: new THREE.Vector2() },
      uHover: { value: 0 },
      uIntensity: { value: 0 },
      uGlareStrength: { value: 0 },
      uGlareSpread: { value: 0 },
      uFoilBandPeriod: { value: 0 },
      uFoilBandContrast: { value: 0 },
      uCardFromPhoto: { value: new THREE.Matrix4() },
      uCardCamera: { value: new THREE.Vector3() },
      uCardHalf: {
        value: new THREE.Vector2(CARD_WIDTH / 2, CARD_HEIGHT / 2),
      },
    },
    defines: CARD_DEFINES,
    vertexShader: PHOTO_VERTEX,
    fragmentShader: PHOTO_FRAGMENT,
    side: THREE.DoubleSide,
    stencilWrite: true,
    stencilRef: CARD_STENCIL_REF,
    stencilFunc: THREE.EqualStencilFunc,
  });
  return photoMaterial;
}

function sharedFrameMaterial() {
  frameMaterial ??= new THREE.ShaderMaterial({
    uniforms: {
      uFrame: { value: null },
      uMask: { value: null },
      uPointer: { value: new THREE.Vector2() },
      uHover: { value: 0 },
      uIntensity: { value: 0 },
      uGlareStrength: { value: 0 },
      uGlareSpread: { value: 0 },
      uFoilBandPeriod: { value: 0 },
      uFoilBandContrast: { value: 0 },
    },
    defines: CARD_DEFINES,
    vertexShader: FRAME_VERTEX,
    fragmentShader: FRAME_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
  return frameMaterial;
}

function textureSize(texture: THREE.Texture) {
  return texture.image as { width: number; height: number };
}

function PhotoLayer({
  open,
  settle,
  src,
  texture,
  mask,
  relief,
  overscan,
  holo,
  glareStrength,
  glareSpread,
  foilBandPeriod,
  foilBandContrast,
  cardPointer,
}: PhotoLayerProps) {
  const gltf = useLoader(cardModelLoader, src);
  const [colorMap, maskMap] = useLoader(THREE.TextureLoader, [
    texture,
    mask ?? NO_MASK,
  ]) as [THREE.Texture, THREE.Texture];
  const meshRef = useRef<THREE.Mesh>(null);
  const liveRelief = useRef(0);
  const liveHolo = useRef(0);
  const liveGlare = useRef(0);

  const maxAnisotropy = useThree((state) =>
    state.gl.capabilities.getMaxAnisotropy(),
  );

  preparePhotoTextures(colorMap, maskMap, maxAnisotropy);

  const material = sharedPhotoMaterial();

  useLayoutEffect(() => {
    const photoSize = textureSize(colorMap);
    const maskSize = textureSize(maskMap);
    const ratio =
      maskSize.width <= 1 || maskSize.height <= 1
        ? 1
        : maskSize.width /
          maskSize.height /
          (photoSize.width / photoSize.height);

    material.uniforms.uPhoto.value = colorMap;
    material.uniforms.uMask.value = maskMap;
    (material.uniforms.uMaskFit as THREE.IUniform<THREE.Vector2>).value.set(
      ratio < 1 ? 1 / ratio : 1,
      ratio < 1 ? 1 : ratio,
    );
  }, [material, colorMap, maskMap]);

  const layer = useMemo(() => {
    const mesh = gltf.scene.getObjectByProperty("isMesh", true) as
      THREE.Mesh | undefined;

    if (!mesh) {
      throw new Error(`${src} contains no mesh`);
    }

    const geometry = mesh.geometry;

    geometry.computeBoundingBox();

    const bounds = geometry.boundingBox;

    if (!bounds) {
      throw new Error(`${src} has no computable bounds`);
    }

    return {
      geometry,
      photoWidth: bounds.max.x - bounds.min.x,
      photoHeight: bounds.max.z - bounds.min.z,
      depthSpan: bounds.max.y - bounds.min.y,
      frontOffset: bounds.max.y,
      center: bounds.getCenter(new THREE.Vector3()),
    };
  }, [gltf, src]);

  useFrame((state, rawDelta) => {
    const delta = frameDelta(rawDelta);
    const mesh = meshRef.current;

    if (!mesh) {
      return;
    }

    (material.uniforms.uPointer as THREE.IUniform<THREE.Vector2>).value.copy(
      cardPointer.pointer,
    );
    material.uniforms.uHover.value = cardPointer.hover;

    if (
      easing.damp(liveHolo, "current", open ? holo : 0, settle * 0.8, delta)
    ) {
      state.invalidate();
    }
    material.uniforms.uIntensity.value = liveHolo.current;

    if (
      easing.damp(
        liveGlare,
        "current",
        open ? glareStrength : 0,
        settle * 0.8,
        delta,
      )
    ) {
      state.invalidate();
    }
    material.uniforms.uGlareStrength.value = liveGlare.current;
    material.uniforms.uGlareSpread.value = glareSpread;
    material.uniforms.uFoilBandPeriod.value = foilBandPeriod;
    material.uniforms.uFoilBandContrast.value = foilBandContrast;

    const camera = state.camera as THREE.PerspectiveCamera;

    const distance = camera.position.z;

    if (
      easing.damp(liveRelief, "current", open ? relief : 0, settle * 0.8, delta)
    ) {
      state.invalidate();
    }

    const liveDepth = Math.max(liveRelief.current, 1e-4);

    const depthPerScale = liveDepth * layer.depthSpan;

    const widthScale =
      (CARD_WIDTH * distance) /
      Math.max(layer.photoWidth * distance - CARD_WIDTH * depthPerScale, 1e-4);
    const heightScale =
      (CARD_HEIGHT * distance) /
      Math.max(
        layer.photoHeight * distance - CARD_HEIGHT * depthPerScale,
        1e-4,
      );

    const scale = Math.max(widthScale, heightScale) * overscan;

    mesh.scale.set(scale, scale * liveDepth, scale);
    mesh.position.set(
      -scale * layer.center.x,
      scale * layer.center.z,
      -scale * liveDepth * layer.frontOffset - PLANE_CLEARANCE,
    );

    mesh.updateMatrix();

    (
      material.uniforms.uCardFromPhoto as THREE.IUniform<THREE.Matrix4>
    ).value.copy(mesh.matrix);
    (material.uniforms.uCardCamera as THREE.IUniform<THREE.Vector3>).value.copy(
      cardPointer.camera,
    );
  });

  return (
    <mesh
      ref={meshRef}
      geometry={layer.geometry}
      material={material}
      rotation={[Math.PI / 2, 0, 0]}
      renderOrder={-1}
      raycast={() => null}
    />
  );
}

function CardFrame({
  open,
  settle,
  frame,
  frameMask,
  holo,
  glareStrength,
  glareSpread,
  foilBandPeriod,
  foilBandContrast,
  cardPointer,
}: CardFrameProps) {
  const [frameMap, maskMap] = useLoader(THREE.TextureLoader, [
    frame,
    frameMask ?? NO_MASK,
  ]) as [THREE.Texture, THREE.Texture];
  const liveHolo = useRef(0);
  const liveGlare = useRef(0);

  const maxAnisotropy = useThree((state) =>
    state.gl.capabilities.getMaxAnisotropy(),
  );

  prepareFrameTextures(frameMap, maskMap, maxAnisotropy);

  const material = sharedFrameMaterial();

  useLayoutEffect(() => {
    material.uniforms.uFrame.value = frameMap;
    material.uniforms.uMask.value = maskMap;
  }, [material, frameMap, maskMap]);

  useFrame((state, rawDelta) => {
    const delta = frameDelta(rawDelta);

    (material.uniforms.uPointer as THREE.IUniform<THREE.Vector2>).value.copy(
      cardPointer.pointer,
    );
    material.uniforms.uHover.value = cardPointer.hover;

    if (
      easing.damp(liveHolo, "current", open ? holo : 0, settle * 0.8, delta)
    ) {
      state.invalidate();
    }
    material.uniforms.uIntensity.value = liveHolo.current;

    if (
      easing.damp(
        liveGlare,
        "current",
        open ? glareStrength : 0,
        settle * 0.8,
        delta,
      )
    ) {
      state.invalidate();
    }
    material.uniforms.uGlareStrength.value = liveGlare.current;
    material.uniforms.uGlareSpread.value = glareSpread;
    material.uniforms.uFoilBandPeriod.value = foilBandPeriod;
    material.uniforms.uFoilBandContrast.value = foilBandContrast;
  });

  return (
    <mesh
      geometry={CARD_GEOMETRY}
      material={material}
      position={[0, 0, FRAME_CLEARANCE]}
      renderOrder={1}
      raycast={() => null}
    />
  );
}

export function Card({
  src,
  texture,
  mask,
  frame,
  frameMask,
  relief,
  overscan,
  holo,
  frameHolo,
  glareStrength,
  glareSpread,
  foilBandPeriod,
  foilBandContrast,
  maxTilt,
  open = true,
  settle = CARD_DEFAULTS.settle,
  tiltTargetRef,
  zoomSourceRef,
  panSourceRef,
}: CardProps) {
  const group = useRef<THREE.Group>(null);
  const hovered = useRef(false);
  const local = useRef<THREE.Vector2>(new THREE.Vector2());
  const cardPointer = useRef<CardPointer>({
    pointer: new THREE.Vector2(),
    hover: 0,
    camera: new THREE.Vector3(),
  });
  const cardRef = useRef<THREE.Mesh>(null);
  const cardInverse = useRef<THREE.Matrix4>(new THREE.Matrix4());

  const tiltLimit = THREE.MathUtils.degToRad(maxTilt);

  useFrame((state, rawDelta) => {
    const delta = frameDelta(rawDelta);
    const camera = state.camera as THREE.PerspectiveCamera;

    camera.position.z = cardCameraDistance(camera.fov, camera.aspect);

    if (!group.current) {
      return;
    }

    const engaged = open && hovered.current;

    const tiltX = engaged ? local.current.y * tiltLimit : 0;
    const tiltY = engaged ? -local.current.x * tiltLimit : 0;

    let moving = easing.dampE(
      group.current.rotation,
      [tiltX, tiltY, 0],
      0.25,
      delta,
    );

    const zoom = zoomSourceRef?.current ?? 1;
    moving =
      easing.damp3(
        group.current.scale,
        engaged ? 1.04 * zoom : zoom,
        0.3,
        delta,
      ) || moving;

    const pan = panSourceRef?.current ?? { x: 0, y: 0 };
    const halfHeight =
      camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const halfWidth = halfHeight * camera.aspect;
    const worldPanX = (pan.x / state.size.width) * halfWidth * 2;
    const worldPanY = -(pan.y / state.size.height) * halfHeight * 2;

    moving =
      easing.damp3(
        group.current.position,
        [worldPanX, worldPanY, 0],
        0.15,
        delta,
      ) || moving;

    if (tiltTargetRef?.current && tiltLimit > 0) {
      const style = tiltTargetRef.current.style;
      style.setProperty(
        "--tilt-x",
        (-group.current.rotation.y / tiltLimit).toFixed(4),
      );
      style.setProperty(
        "--tilt-y",
        (group.current.rotation.x / tiltLimit).toFixed(4),
      );
    }

    moving =
      easing.damp2(
        cardPointer.current.pointer,
        engaged ? [local.current.x, local.current.y] : [0, 0],
        0.2,
        delta,
      ) || moving;
    moving =
      easing.damp(cardPointer.current, "hover", engaged ? 1 : 0, 0.3, delta) ||
      moving;

    if (moving) {
      state.invalidate();
    }

    if (cardRef.current) {
      cardRef.current.updateWorldMatrix(true, false);
      cardInverse.current.copy(cardRef.current.matrixWorld).invert();
      cardPointer.current.camera
        .copy(camera.position)
        .applyMatrix4(cardInverse.current);
    }
  });

  const invalidate = useThree((state) => state.invalidate);

  const onPointerMove = (event: ThreeEvent<PointerEvent>) => {
    if (!event.uv) {
      return;
    }

    local.current.set(event.uv.x * 2 - 1, event.uv.y * 2 - 1);
    invalidate();
  };

  return (
    <group ref={group}>
      <mesh
        ref={cardRef}
        geometry={CARD_GEOMETRY}
        material={sharedWindowMaterial()}
        renderOrder={-2}
        onPointerOver={() => {
          hovered.current = true;
          invalidate();
        }}
        onPointerOut={() => {
          hovered.current = false;
          invalidate();
        }}
        onPointerMove={onPointerMove}
      />

      <PhotoLayer
        open={open}
        settle={settle}
        src={src}
        texture={texture}
        mask={mask}
        relief={relief}
        overscan={overscan}
        holo={holo}
        glareStrength={glareStrength}
        glareSpread={glareSpread}
        foilBandPeriod={foilBandPeriod}
        foilBandContrast={foilBandContrast}
        cardPointer={cardPointer.current}
      />

      <CardFrame
        open={open}
        settle={settle}
        frame={frame}
        frameMask={frameMask}
        holo={frameHolo}
        glareStrength={glareStrength}
        glareSpread={glareSpread}
        foilBandPeriod={foilBandPeriod}
        foilBandContrast={foilBandContrast}
        cardPointer={cardPointer.current}
      />
    </group>
  );
}

export function TradingCard({
  src = `${import.meta.env.BASE_URL}images/manny-pacquiao/mesh.glb`,
  texture = `${import.meta.env.BASE_URL}images/manny-pacquiao/texture.webp`,
  frame = `${import.meta.env.BASE_URL}images/manny-pacquiao/frame.webp`,
  mask,
  frameMask,
  relief = CARD_DEFAULTS.relief,
  overscan = CARD_DEFAULTS.overscan,
  holo = CARD_DEFAULTS.holo,
  frameHolo = CARD_DEFAULTS.frameHolo,
  glareStrength = CARD_DEFAULTS.glareStrength,
  glareSpread = CARD_DEFAULTS.glareSpread,
  foilBandPeriod = CARD_DEFAULTS.foilBandPeriod,
  foilBandContrast = CARD_DEFAULTS.foilBandContrast,
  maxTilt = CARD_DEFAULTS.maxTilt,
  className = "",
}: TradingCardProps) {
  return (
    <div className={`h-dvh w-full overflow-hidden ${className}`}>
      <Canvas
        flat
        dpr={[1, 2]}
        gl={{ stencil: true }}
        camera={{ fov: 40, position: [0, 0, 6] }}
      >
        <Card
          src={src}
          texture={texture}
          mask={mask}
          frame={frame}
          frameMask={frameMask}
          relief={relief}
          overscan={overscan}
          holo={holo}
          frameHolo={frameHolo}
          glareStrength={glareStrength}
          glareSpread={glareSpread}
          foilBandPeriod={foilBandPeriod}
          foilBandContrast={foilBandContrast}
          maxTilt={maxTilt}
        />
      </Canvas>
    </div>
  );
}
