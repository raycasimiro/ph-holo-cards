import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

interface SpatialPhotoPlaneProps {
  image: string;
  depthMap: string;
  /** Maximum parallax shift, in UV units. Past ~0.08 the smearing shows. */
  strength?: number;
  /** Depth value that stays pinned while everything parallaxes around it. */
  anchor?: number;
  /** Overscan. Hides the stretched pixels the parallax drags in from the edges. */
  zoom?: number;
  /** Frame aspect (w/h). Defaults to the image's own, so nothing is distorted. */
  aspect?: number;
}

interface SpatialPhotoProps extends SpatialPhotoPlaneProps {
  className?: string;
}

interface SpatialPhotoUniforms {
  // shaderMaterial's `uniforms` prop is indexed by name, so this must be too
  [uniform: string]: THREE.IUniform<unknown>;
  uImage: THREE.IUniform<THREE.Texture>;
  uDepth: THREE.IUniform<THREE.Texture>;
  uTexel: THREE.IUniform<THREE.Vector2>;
  uCover: THREE.IUniform<THREE.Vector2>;
  uOffset: THREE.IUniform<THREE.Vector2>;
  uStrength: THREE.IUniform<number>;
  uAnchor: THREE.IUniform<number>;
  uZoom: THREE.IUniform<number>;
}

/** `Texture.image` is untyped; loaded bitmaps and elements both size this way. */
function textureSize(texture: THREE.Texture) {
  return texture.image as { width: number; height: number };
}

function SpatialPhotoPlane({
  image,
  depthMap,
  strength = 0.05,
  anchor = 0.45,
  zoom = 1.12,
  aspect,
}: SpatialPhotoPlaneProps) {
  const materialRef = useRef<THREE.ShaderMaterial | null>(null);
  const offset = useRef<THREE.Vector2>(new THREE.Vector2());
  const target = useRef<THREE.Vector2>(new THREE.Vector2());

  const textures = useLoader(THREE.TextureLoader, [image, depthMap]) as [
    THREE.Texture,
    THREE.Texture,
  ];

  const [imageTexture, depthTexture] = textures;

  imageTexture.colorSpace = THREE.SRGBColorSpace;
  // Depth is raw data, not color — decoding it as sRGB would skew the parallax
  depthTexture.colorSpace = THREE.NoColorSpace;

  const imageSize = textureSize(imageTexture);
  const imageAspect = imageSize.width / imageSize.height;
  const frameAspect = aspect ?? imageAspect;

  // Fit the frame inside the canvas. `viewport` is world units at z=0 and is
  // reactive, so this re-solves on resize.
  const viewport = useThree((state) => state.viewport);
  const frameHeight = Math.min(viewport.height, viewport.width / frameAspect);

  // Cover-crop, so overriding `aspect` trims the photo instead of stretching it
  const cover = useMemo(
    () =>
      frameAspect > imageAspect
        ? new THREE.Vector2(1, imageAspect / frameAspect)
        : new THREE.Vector2(frameAspect / imageAspect, 1),
    [frameAspect, imageAspect],
  );

  const uniforms = useMemo<SpatialPhotoUniforms>(() => {
    const depthSize = textureSize(depthTexture);

    return {
      uImage: { value: imageTexture },
      uDepth: { value: depthTexture },
      uTexel: {
        value: new THREE.Vector2(1 / depthSize.width, 1 / depthSize.height),
      },
      uCover: { value: cover.clone() },
      uOffset: { value: new THREE.Vector2() },
      uStrength: { value: strength },
      uAnchor: { value: anchor },
      uZoom: { value: zoom },
    };
    // Everything else is synced per-frame below, so it must not rebuild the
    // object — replacing `uniforms` mid-motion would drop the in-flight offset.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [imageTexture, depthTexture]);

  useFrame(({ pointer, clock }, delta) => {
    const material = materialRef.current;

    if (!material) {
      return;
    }

    material.uniforms.uStrength.value = strength;
    material.uniforms.uAnchor.value = anchor;
    material.uniforms.uZoom.value = zoom;
    (material.uniforms.uCover as THREE.IUniform<THREE.Vector2>).value.copy(
      cover,
    );

    // Idle drift, so the photo reads as dimensional before it's touched. The
    // pointer takes over as it leaves centre, which also covers touch devices
    // (where `pointer` only updates mid-drag) and the pre-input first paint.
    const time = clock.elapsedTime;
    const engaged = Math.min(1, pointer.length() * 1.6);

    target.current.set(
      THREE.MathUtils.lerp(Math.sin(time * 0.35), pointer.x, engaged),
      THREE.MathUtils.lerp(Math.cos(time * 0.27) * 0.6, pointer.y, engaged),
    );

    const offsetUniform = material.uniforms
      .uOffset as THREE.IUniform<THREE.Vector2>;

    // Exponential damping, so the feel is identical at 60Hz and 120Hz
    offset.current.lerp(target.current, 1 - Math.exp(-5 * delta));
    offsetUniform.value.copy(offset.current);
  });

  return (
    <mesh scale={[frameHeight * frameAspect, frameHeight, 1]}>
      <planeGeometry args={[1, 1]} />

      <shaderMaterial
        ref={materialRef}
        uniforms={uniforms}
        vertexShader={`
          varying vec2 vUv;

          void main() {
            vUv = uv;

            gl_Position =
              projectionMatrix *
              modelViewMatrix *
              vec4(position, 1.0);
          }
        `}
        fragmentShader={`
          uniform sampler2D uImage;
          uniform sampler2D uDepth;
          uniform vec2 uTexel;
          uniform vec2 uCover;
          uniform vec2 uOffset;
          uniform float uStrength;
          uniform float uAnchor;
          uniform float uZoom;

          varying vec2 vUv;

          // Depth maps carry hard silhouette edges. Sampling one raw tears
          // along them, so soften it with a 5-tap cross.
          float sampleDepth(vec2 uv) {
            vec2 r = uTexel * 2.0;

            float depth = texture2D(uDepth, uv).r * 0.28;

            depth += texture2D(uDepth, uv + vec2( r.x, 0.0)).r * 0.18;
            depth += texture2D(uDepth, uv + vec2(-r.x, 0.0)).r * 0.18;
            depth += texture2D(uDepth, uv + vec2(0.0,  r.y)).r * 0.18;
            depth += texture2D(uDepth, uv + vec2(0.0, -r.y)).r * 0.18;

            return depth;
          }

          void main() {
            vec2 baseUv = (vUv - 0.5) * uCover / uZoom + 0.5;
            vec2 shift = uOffset * uStrength;

            // Resolve which surface the view ray actually lands on. Offsetting
            // once samples depth at the wrong point, which is why a one-shot
            // displacement reads as a flat smear instead of parallax: near
            // pixels have to win over the far ones they cover. Each pass feeds
            // the corrected position back in, converging on that surface.
            vec2 uv = baseUv;

            for (int i = 0; i < 8; i++) {
              uv = baseUv + shift * (sampleDepth(uv) - uAnchor);
            }

            gl_FragColor = texture2D(
              uImage,
              clamp(uv, vec2(0.0), vec2(1.0))
            );

            // uImage is sRGB, so sampling decodes it to linear. Without these
            // three.js never re-encodes it for the canvas and it looks blown out.
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `}
      />
    </mesh>
  );
}

export function SpatialPhoto({
  image = "/photo.jpg",
  depthMap = "/photo-depth.jpg",
  strength = 0.05,
  anchor = 0.45,
  zoom = 1.12,
  aspect,
  className = "",
}: Partial<SpatialPhotoProps>) {
  return (
    <div className={`spatial-photo ${className}`}>
      <Canvas flat camera={{ position: [0, 0, 2], fov: 40 }}>
        <SpatialPhotoPlane
          image={image}
          depthMap={depthMap}
          strength={strength}
          anchor={anchor}
          zoom={zoom}
          aspect={aspect}
        />
      </Canvas>
    </div>
  );
}
