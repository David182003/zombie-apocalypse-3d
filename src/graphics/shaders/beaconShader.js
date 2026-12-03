// Shader de la baliza de extracción: columna de luz animada y anillo en el suelo.
//
// Se usa con ShaderMaterial, mezcla aditiva y sin escribir profundidad (es luz, no un sólido).
// Vertex shader: pasa las UV y la normal y la dirección de vista en espacio de cámara; con
// uPulse ensancha ligeramente la columna (desplazamiento a lo largo de la normal).
// Fragment shader:
//   bandas  = 0,5 + 0,5 · sin(v · 26 − t · 5)          franjas que suben por la columna
//   borde   = (1 − |n·v|)^1,6                           efecto Fresnel: más brillo en los bordes
//   altura  = (1 − v)^1,4                               se desvanece hacia arriba
//   alfa    = uIntensity · altura · (0,35 + 0,65 · bandas) · (0,4 + 0,6 · borde)
// Uniforms: uTime (s), uColor (HDR), uIntensity (0 = apagada; el juego la enciende al activar la
// extracción), uPulse.

export const beaconVertex = /* glsl */`
  uniform float uPulse;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vUv = uv;
    vec3 p = position + normal * uPulse * 0.08 * (1.0 - uv.y);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;

export const beaconFragment = /* glsl */`
  uniform float uTime, uIntensity;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float bands = 0.5 + 0.5 * sin(vUv.y * 26.0 - uTime * 5.0);
    float edge = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 1.6);
    float height = pow(1.0 - vUv.y, 1.4);
    float a = uIntensity * height * (0.35 + 0.65 * bands) * (0.4 + 0.6 * edge);
    gl_FragColor = vec4(uColor * a, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Anillo del suelo: ondas concéntricas que se expanden (coordenada radial = vUv.x del RingGeometry). */
export const ringFragment = /* glsl */`
  uniform float uTime, uIntensity;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float wave = 0.5 + 0.5 * sin(r * 22.0 - uTime * 4.0);
    float a = uIntensity * smoothstep(1.0, 0.85, r) * smoothstep(0.55, 0.7, r) * (0.4 + 0.6 * wave);
    gl_FragColor = vec4(uColor * a, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
