// Shader del cielo (ShaderMaterial sobre una esfera de 500 m vista desde dentro).
//
// Vertex shader: escribe gl_Position = p.xyww para que la profundidad sea siempre 1 (plano lejano),
// así el cielo queda detrás de todo sin importar el radio de la esfera.
// Fragment shader: degradado horizonte → cénit, disco solar con halo y nubes de humo con ruido fbm
// (5 octavas de value noise), proyectadas sobre un plano usando dir.xz / dir.y.
// Uniforms: uSunDir (dirección hacia el sol), uSunColor (HDR), uFogColor (horizonte), uZenith.

export const skyVertex = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }`;

export const skyFragment = /* glsl */`
  uniform vec3 uSunDir, uSunColor, uFogColor, uZenith;
  varying vec3 vDir;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 5; ++i) { s += a * vnoise(p); p *= 2.03; a *= 0.5; }
    return s;
  }
  void main() {
    vec3 dir = normalize(vDir);
    float h = max(dir.y, 0.0);
    vec3 col = mix(uFogColor * 1.6, uZenith, pow(h, 0.42));
    float s = max(dot(dir, uSunDir), 0.0);
    col += uSunColor * (0.18 * pow(s, 6.0) + 0.5 * pow(s, 48.0));
    col += uSunColor * 6.0 * smoothstep(0.9993, 0.9997, s);
    if (dir.y > 0.01) {
      vec2 uv = dir.xz / (dir.y + 0.18) * 1.3;
      float c = smoothstep(0.42, 0.85, fbm(uv + vec2(3.0, 1.0)));
      float lit = pow(max(dot(normalize(vec3(dir.x, 0.0, dir.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0), 2.0);
      vec3 cloudCol = mix(uZenith * 2.0, uSunColor * 0.35, lit * (1.0 - h));
      col = mix(col, cloudCol, c * smoothstep(0.01, 0.2, dir.y) * 0.85);
    }
    if (dir.y < 0.0) col = uFogColor;
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
