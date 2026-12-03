// Shader de partículas (un único THREE.Points para todas: polvo, chispas, sangre, humo, ceniza).
//
// Vertex shader: tamaño en METROS convertido a píxeles con la perspectiva:
//   gl_PointSize = tamaño · uScale / −z_vista,   uScale = alto_px / (2 · tan(fov/2))
// Fragment shader: círculo suave con gl_PointCoord; los colores con r > 1,5 se tratan como emisivos
// (chispas, brasas) y el resto se multiplica por la luz ambiente uLight.
// Atributos por partícula: color4 (rgb + alfa) y psize. Uniforms: uScale, uLight.

export const particleVertex = /* glsl */`
  attribute vec4 color4;
  attribute float psize;
  uniform float uScale;
  varying vec4 vCol;
  void main() {
    vCol = color4;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = psize > 0.0 ? max(1.0, psize * uScale / -mv.z) : 0.0;
  }`;

export const particleFragment = /* glsl */`
  uniform vec3 uLight;
  varying vec4 vCol;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = vCol.a * smoothstep(1.0, 0.4, d);
    if (a < 0.01) discard;
    vec3 c = vCol.r > 1.5 ? vCol.rgb * 0.5 : vCol.rgb * uLight;
    gl_FragColor = vec4(c, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
