// Babylon 渲染引导：引擎、场景、相机、三光源、阴影、雾、ACES 色调映射、画质三档。
// 与 main.js 中的 three 后端保持同一套画质口径（high/medium/low、pixelRatio、阴影尺寸）。
import {
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  ImageProcessingConfiguration,
  PointLight,
  Scene,
  ShadowGenerator,
  TargetCamera,
  UniversalCamera,
  Vector3,
} from '@babylonjs/core';

export const BABYLON_QUALITY = {
  high: { pixelRatio: 1.5, shadows: true, shadowSize: 2048, label: '高' },
  medium: { pixelRatio: 1.0, shadows: true, shadowSize: 1024, label: '中' },
  low: { pixelRatio: 0.75, shadows: false, shadowSize: 512, label: '低' },
};

// 与 three 一致：颜色按 sRGB 定义、渲染前转线性。Babylon 的 FromHexString 不转，
// 直接当线性用会让所有深色偏亮，必须显式 toLinearSpace。
const lin = (hex) => Color3.FromHexString(hex).toLinearSpace();

export const SUN_OFFSET = new Vector3(46, 88, 30);
const SUN_DIR = SUN_OFFSET.scale(-1).normalize();

export function createBabylonRenderer(canvas, options = {}) {
  const qualityName = BABYLON_QUALITY[options.quality] ? options.quality : 'high';
  let quality = qualityName;

  const engine = new Engine(canvas, true, {
    preserveDrawingBuffer: true, // parity 截图需要从画布直接读像素
    stencil: true,
    powerPreference: 'high-performance',
    doNotHandleContextLost: false,
  }, false);

  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.082, 0.141, 0.227, 1); // #15243a
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogColor = lin('#1d3048');
  scene.fogDensity = 0.0040;
  scene.ambientColor = new Color3(0.11, 0.16, 0.22);

  const ipc = scene.imageProcessingConfiguration;
  ipc.toneMappingEnabled = true;
  ipc.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ipc.exposure = 1.45; // 颜色已转线性；曝光只做轻微提升，不能靠它拉亮度（会把淡蓝补光放大成青白）
  ipc.contrast = 1.10;

  // ---- 相机：默认第三人称漫游；传 fixedCamera 时切固定机位供对比截图 ----
  const fixed = options.fixedCamera;
  let camera;
  if (fixed) {
    camera = new TargetCamera('parity-cam', new Vector3(fixed.x, fixed.y, fixed.z), scene);
    camera.setTarget(new Vector3(fixed.tx, fixed.ty, fixed.tz));
    camera.minZ = 0.1;
    camera.maxZ = 400;
    camera.fov = (62 * Math.PI) / 180;
  } else {
    camera = new UniversalCamera('player-cam', new Vector3(0, 26, 46), scene);
    camera.setTarget(new Vector3(0, 1.2, 0));
    camera.minZ = 0.1;
    camera.maxZ = 400;
    camera.fov = (62 * Math.PI) / 180;
    camera.speed = 0;
    camera.inertia = 0;
    camera.inputs.clear();
  }

  // ---- 光照：半球补光 + 方向主光（投影）+ 两盏霓虹补光 ----
  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
  hemi.intensity = 1.55;
  hemi.diffuse = lin('#b9cede');
  hemi.groundColor = lin('#172534');
  hemi.specular = lin('#25323f');

  const sun = new DirectionalLight('sun', SUN_DIR.clone(), scene);
  sun.position = SUN_OFFSET.clone();
  // 颜色已按 sRGB→线性处理，强度可与 three（2.1）基本对齐；略低一点补偿 StandardMaterial 的镜面项。
  sun.intensity = 2.45;
  sun.diffuse = lin('#dfeaf5');
  sun.specular = lin('#cfe6ff');
  // 固定正交阴影视锥，靠每帧移动 position 跟随玩家，避免大地图把阴影精度摊薄
  sun.autoUpdateExtends = false;
  sun.autoCalcShadowZBounds = false;
  sun.orthoLeft = -46;
  sun.orthoRight = 46;
  sun.orthoTop = 46;
  sun.orthoBottom = -46;
  sun.shadowMinZ = 20;
  sun.shadowMaxZ = 260;

  const shadows = new ShadowGenerator(BABYLON_QUALITY[quality].shadowSize, sun);
  shadows.useBlurExponentialShadowMap = true;
  shadows.blurKernel = 16;
  shadows.darkness = 0.30;
  shadows.bias = 0.0008;
  shadows.normalBias = 0.02;

  const neonFill = new PointLight('neon-fill', new Vector3(-42, 18, 28), scene);
  neonFill.diffuse = lin('#25c8ff');
  neonFill.intensity = 42;
  neonFill.range = 130;

  const magentaFill = new PointLight('magenta-fill', new Vector3(44, 14, -36), scene);
  magentaFill.diffuse = lin('#ff3f9e');
  magentaFill.intensity = 32;
  magentaFill.range = 110;

  function applyQuality(name) {
    const q = BABYLON_QUALITY[name] || BABYLON_QUALITY.high;
    quality = BABYLON_QUALITY[name] ? name : 'high';
    const dpr = Math.min(window.devicePixelRatio || 1, q.pixelRatio);
    engine.setHardwareScalingLevel(1 / dpr);
    shadows.getShadowMap().renderList = q.shadows ? shadows.getShadowMap().renderList : [];
    shadows.getShadowMap().refreshRate = q.shadows ? 1 : 0;
    sun.shadowEnabled = q.shadows;
    meshesReceiveShadow(q.shadows);
    document.documentElement.dataset.quality = quality;
    return quality;
  }

  let receiveShadowMeshes = [];
  function meshesReceiveShadow(on) {
    for (const m of receiveShadowMeshes) m.receiveShadows = on;
  }

  // 把「需要接收阴影」的网格登记进来，画质降档时可统一关闭
  function trackReceiveShadow(mesh) {
    if (!mesh) return mesh;
    receiveShadowMeshes.push(mesh);
    mesh.receiveShadows = true;
    return mesh;
  }

  // 阴影锥跟随：每帧把主光锚点搬到玩家（或相机）附近
  const anchor = new Vector3(0, 0, 0);
  function updateSunAnchor(x, z) {
    anchor.set(x, 0, z);
    sun.position.set(x + SUN_OFFSET.x, SUN_OFFSET.y, z + SUN_OFFSET.z);
  }

  applyQuality(quality);

  function resize() {
    engine.resize();
  }
  window.addEventListener('resize', resize);

  function start(renderLoop) {
    engine.runRenderLoop(() => {
      if (typeof renderLoop === 'function') renderLoop(engine.getDeltaTime() / 1000);
      scene.render();
    });
  }

  return {
    engine,
    scene,
    camera,
    sun,
    shadows,
    hemi,
    neonFill,
    magentaFill,
    get quality() {
      return quality;
    },
    get fps() {
      return engine.getFps();
    },
    applyQuality,
    trackReceiveShadow,
    updateSunAnchor,
    start,
    resize,
    dispose() {
      window.removeEventListener('resize', resize);
      scene.dispose();
      engine.dispose();
    },
  };
}
