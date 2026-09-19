uniform mat4 uCardFromPhoto;

varying vec2 vUv;
varying vec3 vCard;

void main() {
  vUv = uv;

  // This vertex in the card's frame, so the foil can solve for the card plane
  vCard = (uCardFromPhoto * vec4(position, 1.0)).xyz;

  gl_Position =
    projectionMatrix *
    modelViewMatrix *
    vec4(position, 1.0);
}
