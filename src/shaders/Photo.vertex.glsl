uniform mat4 uCardFromPhoto;

varying vec2 vUv;
varying vec3 vCard;

void main() {
  vUv = uv;

  vCard = (uCardFromPhoto * vec4(position, 1.0)).xyz;

  gl_Position =
    projectionMatrix *
    modelViewMatrix *
    vec4(position, 1.0);
}
