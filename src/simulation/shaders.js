import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/**
 * Sets up physically-based Image-Based Lighting (IBL) reflections via RoomEnvironment.
 */
export function setupRealisticEnvironment(renderer, scene) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();
}

/**
 * Custom GLSL atmospheric sky dome with procedural sun halo & soft stylized clouds.
 */
export function createSkyDomeShader(sunDirection = new THREE.Vector3(0.45, 0.65, 0.55).normalize()) {
  const geo = new THREE.SphereGeometry(145, 36, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDirection.clone().normalize() },
      uTopColor: { value: new THREE.Color(0x2563eb) },
      uMidColor: { value: new THREE.Color(0x7dd3fc) },
      uHorizonColor: { value: new THREE.Color(0xfef3c7) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);

        vec3 sky = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.24, h));
        sky = mix(sky, uTopColor, smoothstep(0.22, 0.85, h));

        // Sun disc + warm atmospheric glow
        float sunDot = max(dot(dir, uSunDir), 0.0);
        float sunGlow = pow(sunDot, 12.0) * 0.42 + pow(sunDot, 180.0) * 0.9;
        sky += vec3(1.0, 0.94, 0.78) * sunGlow;

        // Soft drifting clouds near upper sky
        if (dir.y > 0.06) {
          vec2 uv = dir.xz / (dir.y + 0.18) * 1.4 + vec2(uTime * 0.012, uTime * 0.005);
          float c = noise(uv * 2.2) * 0.6 + noise(uv * 4.5) * 0.4;
          float cloudMask = smoothstep(0.58, 0.82, c) * smoothstep(0.06, 0.28, dir.y);
          sky = mix(sky, vec3(0.98, 0.99, 1.0), cloudMask * 0.45);
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  return {
    mesh,
    update(timeSec) {
      mat.uniforms.uTime.value = timeSec;
    },
  };
}

/**
 * Custom GLSL animated holographic sensor / parking bay field shader.
 */
export function createSensorFieldMaterial(colorHex = 0x22c55e, scanSpeed = 1.6) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uSpeed: { value: scanSpeed },
      uActiveBoost: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uSpeed;
      uniform float uActiveBoost;
      varying vec2 vUv;

      void main() {
        // Subtle tech grid
        vec2 grid = abs(fract(vUv * vec2(6.0, 10.0) - 0.5) - 0.5) / fwidth(vUv * vec2(6.0, 10.0));
        float line = 1.0 - min(min(grid.x, grid.y), 1.0);

        // Moving radar sweep wave
        float sweepPos = fract(uTime * uSpeed * 0.45);
        float sweep = exp(-abs(vUv.y - sweepPos) * 14.0);

        // Glowing border
        float edgeX = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
        float edgeY = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
        float border = 1.0 - (edgeX * edgeY);

        float alpha = (0.12 + line * 0.14 + sweep * 0.36 + border * 0.45) * (1.0 + uActiveBoost * 0.8);
        vec3 col = uColor * (0.95 + sweep * 0.7 + uActiveBoost * 0.5);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
      }
    `,
  });
}
