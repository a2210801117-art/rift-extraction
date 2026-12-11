// 世界网格：地面贴图、岩壁、草丛、水面、基地装饰、小地图底图
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { N, CS, HALF, T, grid, zone, idx, cx2w, mapInfo, inGrid } from './map.js';
import { mulberry32 } from './util.js';

export const world = {
  group: null,
  sideStage: null,
  sideStageTexture: null,
  bushClusters: [],
  crystals: [],
  fountains: [],
  enemyBaseProps: [],
  water: null,
  time: 0,
};

const cellPx = (size) => size / N;
const natureLoader = new GLTFLoader();

async function addNatureBatch(group, url, placements) {
  if (!placements.length) return false;
  const gltf = await natureLoader.loadAsync(url);
  const source = gltf.scene;
  source.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(source);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  if (!size.x || !size.y || !size.z) return false;
  const normalize = new THREE.Matrix4().makeScale(1, 1, 1)
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z));
  const unitScale = (p) => new THREE.Matrix4().compose(
    new THREE.Vector3(p.x, p.y || 0, p.z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw || 0),
    new THREE.Vector3(p.width / size.x, p.height / size.y, p.depth / size.z),
  );
  source.traverse((node) => {
    if (!node.isMesh || !node.geometry || !node.material) return;
    const batch = new THREE.InstancedMesh(node.geometry, node.material, placements.length);
    batch.name = `nature:${url.split('/').pop()}`;
    batch.castShadow = true;
    batch.receiveShadow = true;
    batch.frustumCulled = false;
    for (let i = 0; i < placements.length; i++) {
      const matrix = unitScale(placements[i]).multiply(normalize).multiply(node.matrixWorld);
      batch.setMatrixAt(i, matrix);
    }
    batch.instanceMatrix.needsUpdate = true;
    group.add(batch);
  });
  return true;
}

function paintGround(size) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const cp = cellPx(size);
  // Paint the biome mask at map resolution, then upscale smoothly. The old
  // full-resolution square fills exposed every logic cell as a visible tile.
  const biome = document.createElement('canvas'); biome.width = biome.height = N;
  const bctx = biome.getContext('2d');
  const pixels = bctx.createImageData(N, N);
  const rng = mulberry32(77);
  const c = new THREE.Color();
  // 赛博朋克夜城地坪：石灰岩/草地一律换成湿沥青、抛光混凝土与排污渠。
  // 亮度刻意压在 12%~20%，让霓虹（lane strip / 墙顶灯带 / 招牌）成为唯一亮源。
  const river = new THREE.Color('#12414a');
  const shore = new THREE.Color('#3b4d5c'); // 氧化金属与湿混凝土浅滩
  // 夜城地坪：比自然地面暗一档即可，压太黑会让整张图失去材质信息（实测 #1b2531 直接糊成黑块）。
  // 亮度交给霓虹与楼顶灯箱，地面只需要"看得清路面"。
  const cols = {
    [T.GROUND]: '#3b4c5e', // 厂区地坪：深蓝黑沥青
    [T.BUSH]: '#2b4248',  // 遮蔽区：偏青的湿暗地坪
    [T.LANE]: '#4a5a6b',  // 主干道：抛光混凝土
    [T.RIVER]: '#14545d', // 排污渠：荧光液底
    [T.WALL]: '#1f2836',  // 建筑基座
  };
  for (let cz = 0; cz < N; cz++) {
    for (let cx = 0; cx < N; cx++) {
      const i = idx(cx, cz);
      const t = grid[i];
      if (t === T.BASE) c.set(zone[i] === 1 ? '#173a5e' : zone[i] === 2 ? '#4d1a38' : '#28323f');
      else c.set(cols[t]);
      if (t === T.LANE) {
        const d = Math.abs(cx - cz) / Math.SQRT2;
        if (d < 4.5) c.lerp(river, (1 - d / 4.5) * 0.85);
      }
      // 河岸过渡带：邻接河水的陆地格混入浅滩色，减少一条笔直的材质切线
      if (t === T.GROUND || t === T.BUSH) {
        let wet = 0;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx, nz = cz + dz;
          if (!inGrid(nx, nz)) continue;
          const nt = grid[idx(nx, nz)];
          if (nt === T.RIVER || (nt === T.LANE && Math.abs(nx - nz) / Math.SQRT2 < 4)) wet++;
        }
        if (wet) c.lerp(shore, Math.min(0.55, wet * 0.09));
      }
      // Tiny low frequency shifts add biome variation without checkerboard tiles.
      c.offsetHSL(0, 0, (rng() - 0.5) * 0.004);
      const p = (cz * N + cx) * 4;
      pixels.data[p] = Math.round(c.r * 255); pixels.data[p + 1] = Math.round(c.g * 255); pixels.data[p + 2] = Math.round(c.b * 255); pixels.data[p + 3] = 255;
    }
  }
  bctx.putImageData(pixels, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(biome, 0, 0, size, size);
  // No global square grid: put the detail into irregular soil/grass flecks so
  // the MOBA lane reads as earth and stone instead of Minecraft paving.
  // 墙边压暗（伪环境光遮蔽）
  for (let cz = 1; cz < N - 1; cz++) {
    for (let cx = 1; cx < N - 1; cx++) {
      if (grid[idx(cx, cz)] === T.WALL) continue;
      const x = cx * cp, z = cz * cp, w = cp * 0.55;
      const edge = (x0, z0, x1, z1, rx, rz, rw, rh) => {
        const g = ctx.createLinearGradient(x0, z0, x1, z1);
        g.addColorStop(0, 'rgba(0,0,0,0.42)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(rx, rz, rw, rh);
      };
      if (grid[idx(cx, cz - 1)] === T.WALL) edge(x, z, x, z + w, x, z, cp, w);
      if (grid[idx(cx, cz + 1)] === T.WALL) edge(x, z + cp, x, z + cp - w, x, z + cp - w, cp, w);
      if (grid[idx(cx - 1, cz)] === T.WALL) edge(x, z, x + w, z, x, z, w, cp);
      if (grid[idx(cx + 1, cz)] === T.WALL) edge(x + cp, z, x + cp - w, z, x + cp - w, z, w, cp);
    }
  }
  // Soft organic ground grain. Square pixel speckles used to make the full
  // map read like a tiled game even after the biome mask was smoothed.
  for (let k = 0; k < 24000; k++) {
    const x = rng() * size, y = rng() * size;
    const light = rng() < 0.5;
    const alpha = 0.008 + rng() * 0.022;
    // 冷白磨损 vs 纯黑油污，不用任何暖黄/草绿
    ctx.fillStyle = light ? `rgba(206,228,255,${alpha})` : `rgba(3,7,12,${alpha * 1.6})`;
    const rx = 1.2 + rng() * 4.8, ry = 0.7 + rng() * 2.2;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // 湿地反光：把霓虹灯（青 / 品红 / 紫）的倒影打成横向拖尾，赛博朋克的关键质感
  const reflect = ['rgba(40,208,255,0.20)', 'rgba(255,64,150,0.15)', 'rgba(140,90,255,0.15)', 'rgba(60,240,210,0.16)'];
  for (let k = 0; k < 5200; k++) {
    const x = rng() * size, y = rng() * size;
    const cx = Math.floor(x / cp), cz = Math.floor(y / cp);
    const t = grid[idx(cx, cz)];
    if (t === T.WALL) continue;
    ctx.fillStyle = reflect[(rng() * reflect.length) | 0];
    ctx.beginPath();
    ctx.ellipse(x, y, 4 + rng() * 15, 1.0 + rng() * 2.6, (rng() - 0.5) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // 人行道/路缘的分道线：只在主干道上画断续白线，给废弃新城留下"曾经有人管"的痕迹
  ctx.save();
  for (let cz = 0; cz < N; cz++) {
    for (let cx = 0; cx < N; cx++) {
      if (grid[idx(cx, cz)] !== T.LANE) continue;
      if (rng() > 0.55) continue;
      const px = cx * cp, pz = cz * cp;
      ctx.fillStyle = `rgba(190,220,235,${0.05 + rng() * 0.07})`;
      ctx.fillRect(px + cp * 0.1, pz + cp * 0.48, cp * 0.8, cp * 0.045);
    }
  }
  ctx.restore();
  return cv;
}

function paintMask(size) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const mask = document.createElement('canvas'); mask.width = mask.height = N;
  const mctx = mask.getContext('2d'); const pixels = mctx.createImageData(N, N);
  for (let cz = 0; cz < N; cz++) {
    for (let cx = 0; cx < N; cx++) {
      const i = idx(cx, cz);
      const wet = grid[i] === T.RIVER || (grid[i] === T.LANE && Math.abs(cx - cz) / Math.SQRT2 < 4);
      const p = i * 4; pixels.data[p] = pixels.data[p + 1] = pixels.data[p + 2] = 255; pixels.data[p + 3] = wet ? 255 : 0;
    }
  }
  mctx.putImageData(pixels, 0, 0); ctx.imageSmoothingEnabled = true; ctx.drawImage(mask, 0, 0, size, size);
  return cv;
}

function paintGroundMaterialMask(size) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const mask = document.createElement('canvas');
  mask.width = mask.height = N;
  const mctx = mask.getContext('2d');
  const pixels = mctx.createImageData(N, N);
  for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) {
    const i = idx(cx, cz), p = i * 4;
    // Keep the authored pavement material on walkable dry ground and lanes;
    // let the existing liquid and wall materials retain their own identity.
    const visible = grid[i] === T.GROUND || grid[i] === T.BUSH || grid[i] === T.LANE;
    pixels.data[p] = pixels.data[p + 1] = pixels.data[p + 2] = visible ? 255 : 0;
    pixels.data[p + 3] = 255;
  }
  mctx.putImageData(pixels, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(mask, 0, 0, size, size);
  return cv;
}

// 程序化「预制混凝土挂板 + 金属压条」纹理。
// 早期这里是沉积岩层理，整张图读作峡谷；赛博朋克需要的是人工拼装的板材，
// 因此改为等距板缝 + 铆钉 + 渗出的冷光，让实例化方块看起来是建筑体而不是石头。
function makeRockTexture(size = 128) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const rng = mulberry32(1337);
  // 板面底色调成冷灰蓝，但亮度必须和原来的岩石灰浆(#8a8f88)同档：
  // 材质色 × 实例色 × 贴图是三重相乘，任一层压暗都会让墙体塌成黑块。
  ctx.fillStyle = '#828c99';
  ctx.fillRect(0, 0, size, size);
  // 预制板拼缝：横缝更宽（楼层线），竖缝错缝（板幅）
  for (let y = 0; y < size; y += 64) {
    ctx.fillStyle = 'rgba(4,8,13,0.55)';
    ctx.fillRect(0, y, size, 2);
    ctx.fillStyle = 'rgba(150,180,205,0.10)';
    ctx.fillRect(0, y + 2, size, 1);
  }
  for (let row = 0; row < size / 64; row++) {
    const offset = (row % 2) * 32;
    for (let x = offset; x < size; x += 64) {
      ctx.fillStyle = 'rgba(4,8,13,0.42)';
      ctx.fillRect(x, row * 64, 1.5, 32);
    }
  }
  // 铆钉 / 螺栓
  for (let row = 0; row < size / 64; row++) {
    for (let x = (row % 2) * 32 + 8; x < size; x += 64) {
      ctx.fillStyle = 'rgba(180,200,220,0.13)';
      ctx.fillRect(x, row * 64 + 30, 1.8, 1.8);
    }
  }
  // 锈水痕：从板缝往下淌，少量暖色是夜城里唯一允许的暖调
  for (let k = 0; k < 9; k++) {
    const x = rng() * size, w = 1 + rng() * 3, h = 8 + rng() * 26;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(120,66,36,0.30)');
    g.addColorStop(1, 'rgba(120,66,36,0)');
    ctx.save();
    ctx.translate(x, rng() * size);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  // 荧光渗漏：极少量冷光点，避免整面墙死板
  for (let k = 0; k < 14; k++) {
    ctx.fillStyle = rng() < 0.6 ? 'rgba(60,220,255,0.22)' : 'rgba(255,70,160,0.18)';
    ctx.fillRect(rng() * size, rng() * size, 1 + rng() * 3, 1);
  }
  // 颗粒：噪点压得很轻，保持板面平整
  for (let k = 0; k < 2000; k++) {
    const x = rng() * size, y = rng() * size;
    ctx.fillStyle = rng() < 0.5 ? 'rgba(200,225,245,0.05)' : 'rgba(0,0,0,0.10)';
    ctx.fillRect(x, y, 1 + rng() * 2, 1 + rng() * 2);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeNoiseTexture(size = 128) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  // 排污渠里的荧光液：暗青底 + 荧光绿反光，不再是河水的那种天蓝
  ctx.fillStyle = '#0d3a3e';
  ctx.fillRect(0, 0, size, size);
  const rng = mulberry32(5);
  for (let k = 0; k < 260; k++) {
    const x = rng() * size, y = rng() * size, r = 4 + rng() * 16;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const light = rng() < 0.45;
    // 收敛高光：降低 alpha、放大光斑，避免连续大块白蓝反光
    g.addColorStop(0, light ? 'rgba(122,255,226,0.16)' : 'rgba(4,34,38,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    // 绘制 4 份以保证平铺无缝
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      ctx.beginPath();
      ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildWorld(scene) {
  const rng = mulberry32(99);
  const sidePresentation = new URLSearchParams(globalThis.location?.search || '').get('view') !== '3d';
  const group = new THREE.Group();
  world.group = group;
  world.sideStage = null;
  if (world.sideStageTexture) world.sideStageTexture.dispose();
  world.sideStageTexture = null;
  world.bushClusters = [];
  world.fountains = [];
  world.enemyBaseProps = [];
  world.crystals = [];
  world.natureFallbacks = [];
  world.natureTreePlacements = [];

  // ---- 地面 ----
  const groundTex = new THREE.CanvasTexture(paintGround(2048));
  groundTex.colorSpace = THREE.SRGBColorSpace;
  groundTex.anisotropy = 8;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2),
    // 一点自发光：夜城里地面永远被城市灯光泡着，不能因为落在建筑阴影里就变成纯黑
    // （阴影只削方向光，环境光补不回中间调，实测大面积路面对比度直接崩掉）。
    new THREE.MeshLambertMaterial({ map: groundTex, emissive: 0x1c2a3c, emissiveIntensity: 1 })
  );
  ground.rotation.x = -Math.PI / 2;
  group.add(ground);

  // AI-authored cyberpunk alloy plates add a restrained material pass over
  // walkable terrain while the existing biome texture keeps its lane/river
  // colors and wall AO. A separate layer avoids baking or regenerating art.
  const groundDetailMask = new THREE.CanvasTexture(paintGroundMaterialMask(1024));
  const groundDetailTexture = new THREE.TextureLoader().load('/assets/ai-generated/tiles/iso-ground-base-1254.png');
  groundDetailTexture.colorSpace = THREE.SRGBColorSpace;
  groundDetailTexture.wrapS = groundDetailTexture.wrapT = THREE.RepeatWrapping;
  groundDetailTexture.repeat.set(8, 8);
  groundDetailTexture.anisotropy = 8;
  const groundDetail = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2),
    new THREE.MeshBasicMaterial({
      map: groundDetailTexture,
      alphaMap: groundDetailMask,
      transparent: true,
      // Keep the AI alloy visible while allowing the painted biome color to
      // show through; opacity below full strength softens the zone boundary.
      opacity: 0.55,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    }),
  );
  groundDetail.name = 'AI_Cyberpunk_Ground_Material_Overlay';
  groundDetail.rotation.x = -Math.PI / 2;
  groundDetail.position.y = 0.012;
  groundDetail.renderOrder = 1;
  group.add(groundDetail);

  // Broken neon guidance strips make the old stone lane read as a reclaimed
  // transit corridor without changing any grid cell, collision or path.
  const laneCells=[];
  for(let cz=0;cz<N;cz++)for(let cx=0;cx<N;cx++)if(grid[idx(cx,cz)]===T.LANE)laneCells.push([cx,cz]);
  const laneSegments=[[[5,61],[5,5]],[[5,5],[61,5]],[[19,75],[75,75]],[[75,75],[75,19]],[[17,63],[63,17]]];
  const stripCount=laneSegments.reduce((sum,segment)=>sum+Math.ceil(Math.hypot(segment[1][0]-segment[0][0],segment[1][1]-segment[0][1])*CS/6)*3,0);
  if(stripCount){
    const strips=new THREE.InstancedMesh(new THREE.BoxGeometry(2.2,.018,.055),new THREE.MeshBasicMaterial({color:0xffffff,toneMapped:false}),stripCount);
    strips.name='Cyberpunk_Lane_Guidance';strips.frustumCulled=false;
    const matrix=new THREE.Matrix4(),position=new THREE.Vector3(),rotation=new THREE.Quaternion(),scale=new THREE.Vector3(1,1,1),color=new THREE.Color();
    let at=0;
    for(const [[sx,sz],[ex,ez]] of laneSegments){
      const ax=cx2w(sx),az=cx2w(sz),bx=cx2w(ex),bz=cx2w(ez),dx=bx-ax,dz=bz-az,len=Math.hypot(dx,dz)||1;
      const yaw=-Math.atan2(dz,dx);rotation.setFromAxisAngle(new THREE.Vector3(0,1,0),yaw);
      const steps=Math.ceil(len/6),nx=-dz/len,nz=dx/len;
      for(let i=0;i<steps;i++){
        const t=(i+.5)/steps,x=ax+dx*t,z=az+dz*t;
        for(const offset of [-4,0,4]){
          position.set(x+nx*offset,.035,z+nz*offset);matrix.compose(position,rotation,scale);strips.setMatrixAt(at,matrix);
          color.setHex((i+Math.round(offset))%4===0?0xff3d9d:0x24cfff);strips.setColorAt(at,color);at++;
        }
      }
    }
    strips.instanceMatrix.needsUpdate=true;if(strips.instanceColor)strips.instanceColor.needsUpdate=true;group.add(strips);
  }
  const addGuidePylon=(x,z,color)=>{
    const pylon=new THREE.Group();pylon.name='Cyberpunk_Holo_Guide';
    const metal=new THREE.MeshStandardMaterial({color:0x263b4d,metalness:.72,roughness:.3});
    const neon=new THREE.MeshBasicMaterial({color,toneMapped:false});
    const base=new THREE.Mesh(new THREE.CylinderGeometry(.34,.48,.22,8),metal);base.position.y=.11;pylon.add(base);
    const mast=new THREE.Mesh(new THREE.BoxGeometry(.13,2.7,.13),metal);mast.position.y=1.48;pylon.add(mast);
    const core=new THREE.Mesh(new THREE.BoxGeometry(.09,2.25,.035),neon);core.position.set(0,1.5,.09);pylon.add(core);
    const screen=new THREE.Mesh(new THREE.PlaneGeometry(.88,.52),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.28,side:THREE.DoubleSide,depthWrite:false,toneMapped:false}));screen.position.set(0,2.5,.13);pylon.add(screen);
    const frame=new THREE.Mesh(new THREE.BoxGeometry(1.02,.055,.06),neon);frame.position.set(0,2.78,.14);pylon.add(frame);
    const foot=new THREE.Mesh(new THREE.BoxGeometry(1.02,.055,.06),neon);foot.position.set(0,2.22,.14);pylon.add(foot);
    pylon.position.set(x,0,z);group.add(pylon);
  };
  // Paired, non-colliding beacons mark the old lane like a ruined maglev route.
  for(let i=26;i<laneCells.length;i+=64){
    const [cx,cz]=laneCells[i],x=cx2w(cx),z=cx2w(cz),offset=2.9/Math.SQRT2;
    addGuidePylon(x+offset,z-offset,0x25cfff);
    addGuidePylon(x-offset,z+offset,0xff3d9d);
  }
  // A distant megacity skyline rises beyond the canyon rim. It is visual-only
  // and sits outside the walkable grid, giving every map edge a 2070 backdrop.
  const skylineSpecs=[];
  for(let i=0;i<32;i++){
    const edge=i%4,slot=(i/4)|0,along=-HALF+18+slot*38+(rng()-.5)*10;
    const width=5+rng()*6,depth=5+rng()*7,height=15+rng()*22;
    const x=edge===0?-HALF-9:edge===1?HALF+9:along;
    const z=edge===2?-HALF-9:edge===3?HALF+9:along;
    skylineSpecs.push({x,z,width,depth,height,edge});
  }
  const buildings=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial({color:0x30475c,metalness:.12,roughness:.55,emissive:0x0d1c30,emissiveIntensity:.9}),skylineSpecs.length);
  const windows=new THREE.InstancedMesh(new THREE.BoxGeometry(.10,1,.09),new THREE.MeshBasicMaterial({color:0xffffff,toneMapped:false}),skylineSpecs.length*2);
  buildings.name='Cyberpunk_Skyline';windows.name='Cyberpunk_Skyline_Neon';buildings.frustumCulled=false;windows.frustumCulled=false;
  const towerMatrix=new THREE.Matrix4(),towerPos=new THREE.Vector3(),towerScale=new THREE.Vector3(),towerQuat=new THREE.Quaternion(),neonColor=new THREE.Color();
  for(let i=0;i<skylineSpecs.length;i++){
    const b=skylineSpecs[i];towerPos.set(b.x,b.height*.5,b.z);towerScale.set(b.width,b.height,b.depth);towerMatrix.compose(towerPos,towerQuat,towerScale);buildings.setMatrixAt(i,towerMatrix);
    for(let side=0;side<2;side++){
      const j=i*2+side,faceX=b.edge<2?(b.x+(b.edge===0?1:-1)*(b.width*.5+.06)):b.x+(side?b.width*.22:-b.width*.22),
        faceZ=b.edge>=2?(b.z+(b.edge===2?1:-1)*(b.depth*.5+.06)):b.z+(side?b.depth*.22:-b.depth*.22);
      towerPos.set(faceX,b.height*.55,faceZ);towerScale.set(.10,b.height*.72,.09);towerMatrix.compose(towerPos,towerQuat,towerScale);windows.setMatrixAt(j,towerMatrix);
      neonColor.setHex((i+side)%3===0?0xff3d9d:0x25cfff);windows.setColorAt(j,neonColor);
    }
  }
  buildings.instanceMatrix.needsUpdate=true;windows.instanceMatrix.needsUpdate=true;if(windows.instanceColor)windows.instanceColor.needsUpdate=true;group.add(buildings,windows);

  // ---- 水面 ----
  const maskTex = new THREE.CanvasTexture(paintMask(512));
  const waterTex = makeNoiseTexture();
  waterTex.repeat.set(14, 14);
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2),
    new THREE.MeshBasicMaterial({
      map: waterTex,
      alphaMap: maskTex,
      transparent: true,
      opacity: 0.50,
      depthWrite: false,
      color: 0x35e0c0,
    })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.06;
  water.renderOrder = 1;
  group.add(water);
  world.water = water;

  // ---- 岩壁（视觉打散：临路墙拆成错落岩石簇，不改 grid 碰撞与路线） ----
  const wallCells = [];
  for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) if (grid[idx(cx, cz)] === T.WALL) wallCells.push([cx, cz]);
  const rockPlacements = [];
  // Irregular faceted boulders replace the repeated cube wall silhouettes;
  // collision remains on the grid, so the visual change cannot alter routes.
  // 建筑体块用方形。二十面体不管换成什么颜色，轮廓都还是"石头"，
  // 只有直角体块才读得出被拆毁的街区。
  const rockGeo = new THREE.BoxGeometry(1, 1, 1);
  const mossGeo = new THREE.IcosahedronGeometry(.5, 0);
  const rockTex = makeRockTexture();
  // 建筑外墙：预制混凝土挂板。
  // metalness 必须压到接近 0：Three 的 PBR 在没有 envMap 时，metalness 越高漫反射越少，
  // 0.18 就足以让整面墙塌成纯黑（实测截图里建筑只剩黑色剪影）。
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xdfe6ef, map: rockTex, roughness: .82, metalness: .04 });
  const capMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  // 容量按最坏情况（每格 3 块）预留，未用的实例 scale=0 隐藏
  const CAP = wallCells.length * 3;
  const walls = new THREE.InstancedMesh(rockGeo, wallMat, CAP);
  const caps = new THREE.InstancedMesh(mossGeo, capMat, CAP);
  const treeCells = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  const yAxis = new THREE.Vector3(0, 1, 0);
  // 注意：实例色是乘在材质色上的，旧值 #626c62（线性 0.12）会把外墙压成黑块。
  // 冷蓝灰必需给到接近白的高亮度，才能让「材质 × 实例色 × 贴图」三重相乘后仍然是可读的中灰。
  const c1 = new THREE.Color('#c2d0e2'), c2 = new THREE.Color('#e6eefa');
  const g1 = new THREE.Color('#1b3a3f'), g2 = new THREE.Color('#265055');
  // 楼顶灯箱：每个临路建筑格盖一片发光顶面，是"这是建筑不是石头"的第一读法
  const edgeSpecs = [];
  // 立面竖招牌：赛博朋克最标志性的元素，方块楼本身没有任何"城市信息"时最缺这一笔
  const signSpecs = [];
  let wi = 0;
  for (const [cx, cz] of wallCells) {
    let open = 0, jungle = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const x2 = cx + dx, z2 = cz + dz;
        if (!inGrid(x2, z2)) continue;
        const t = grid[idx(x2, z2)];
        if (t !== T.WALL) {
          open++;
          if (t === T.GROUND || t === T.BUSH) jungle++;
        }
      }
    }
    const wx = cx2w(cx), wz = cx2w(cz);
    // 临路墙（open>=3）拆成 2~3 块错落岩石；内部墙保持整块，但高度差拉大
    const rubble = open >= 3 && rng() < 0.7;
    const chunks = rubble ? 2 + (rng() < 0.5 ? 1 : 0) : 1;
    let topH = 0;
    for (let k = 0; k < chunks; k++) {
      const h = rubble
        ? 1.55 + rng() * 2.55                    // low, overlapping outcrops
        : open ? 2.7 + rng() * 2.6 : 4.2 + rng() * 2.8;
      // Side view needs readable silhouettes and visible heroes. Render the
      // same collision cells as low cover; tile collision remains unchanged.
      const visualH = sidePresentation ? (open ? Math.min(h, 0.46) : 0) : h;
      topH = Math.max(topH, visualH);
      const rot = (rng() - 0.5) * 0.5;
      q.setFromAxisAngle(yAxis, rot);
      const ox = rubble ? (rng() - 0.5) * CS * 0.7 : 0;
      const oz = rubble ? (rng() - 0.5) * CS * 0.7 : 0;
      const w = rubble ? CS * (0.72 + rng() * 0.46) : CS * (1.04 + rng() * 0.16);
      // Box 的原点在几何中心，必须抬到半高才是「立在地面上」；原来的二十面体是沉一半露一半。
      pos.set(wx + ox, visualH * 0.5, wz + oz);
        scl.set(w * (0.92 + rng() * .18), visualH, w * (0.86 + rng() * .22));
      m.compose(pos, q, scl);
      walls.setMatrixAt(wi, m);
      walls.setColorAt(wi, col.copy(c1).lerp(c2, rng()));
      // Keep detailed rock instances on the visible edge of wall formations;
      // deep interior cells stay hidden behind the natural cliff silhouette.
      if (open > 0 && (!rubble || k === 0)) {
        rockPlacements.push({ x: pos.x, y: 0, z: pos.z, yaw: rot, width: Math.min(scl.x, CS * 1.08), height: visualH, depth: Math.min(scl.z, CS * 1.06) });
      }
      // Do not put a flat green cap on every rock: that repeating top pattern
      // read as block terrain at camera height. Ground plants are authored separately.
      scl.set(0, 0, 0); m.compose(pos, q, scl); caps.setMatrixAt(wi, m);
      wi++;
    }
    // 楼顶灯箱只给"露在外面"的建筑（临路或有开口），内部实心块保持黑，避免全图均匀发亮
    if (open > 0) {
      // 灯箱只占楼顶中央一小块：铺满整个顶面从俯视看就是一片彩色地垫
      edgeSpecs.push({ x: wx, z: wz, y: topH + 0.035, w: CS * (0.40 + rng() * 0.18) });
      // 立面竖招牌：挑一个真正朝外的方向挂，避免挂进实心体里
      if (rng() < 0.5) {
        const dirs = [];
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx2 = cx + dx, nz2 = cz + dz;
          if (inGrid(nx2, nz2) && grid[idx(nx2, nz2)] !== T.WALL) dirs.push([dx, dz]);
        }
        if (dirs.length) {
          const [dx, dz] = dirs[(rng() * dirs.length) | 0];
          signSpecs.push({
            x: wx + dx * CS * 0.56,
            z: wz + dz * CS * 0.56,
            y: topH * 0.52,
            h: Math.max(1.4, topH * 0.66),
            yaw: dx !== 0 ? Math.PI / 2 : 0,
          });
        }
      }
    }
    if (open && jungle >= 2 && rng() < 0.26) treeCells.push([cx, cz, sidePresentation ? 1.9 : (rubble ? 2.6 : 5)]);
  }
  // 剩余未用实例隐藏
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = wi; i < CAP; i++) { walls.setMatrixAt(i, zero); caps.setMatrixAt(i, zero); }
  walls.instanceMatrix.needsUpdate = true;
  caps.instanceMatrix.needsUpdate = true;
  if (walls.instanceColor) walls.instanceColor.needsUpdate = true;
  if (caps.instanceColor) caps.instanceColor.needsUpdate = true;
  walls.frustumCulled = false;
  caps.frustumCulled = false;
  group.add(walls);
  world.natureFallbacks.push(walls);

  // ---- 楼顶灯箱：整块建筑顶面发光，是"这是建筑不是石头"最省成本的一击 ----
  // 一个 InstancedMesh 搞定全图，逐实例颜色；透明度压在 0.55 让它像被城市光污染的楼顶，
  // 而不是塑料发光板。
  if (edgeSpecs.length) {
    const roof = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 0.05, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, opacity: 0.70, depthWrite: false }),
      edgeSpecs.length,
    );
    roof.name = 'Cyberpunk_Roof_Light';
    roof.frustumCulled = false;
    const neon = new THREE.Color();
    const roofPalette = [0x2ad0ff, 0x2ad0ff, 0x2ad0ff, 0x18f0d0, 0xff3d9d, 0x8b5cff, 0xffc23d];
    edgeSpecs.forEach((sp, i) => {
      pos.set(sp.x, sp.y, sp.z);
      q.identity();
      scl.set(sp.w, 1, sp.w);
      m.compose(pos, q, scl);
      roof.setMatrixAt(i, m);
      neon.setHex(roofPalette[(rng() * roofPalette.length) | 0]);
      roof.setColorAt(i, neon);
    });
    roof.instanceMatrix.needsUpdate = true;
    if (roof.instanceColor) roof.instanceColor.needsUpdate = true;
    roof.castShadow = false;
    roof.receiveShadow = false;
    group.add(roof);
  }

  // ---- 立面竖招牌：一个 InstancedMesh 铺满全图，是整个夜城"活气"的来源 ----
  if (signSpecs.length) {
    const sign = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.18, 1, 0.07),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      signSpecs.length,
    );
    sign.name = 'Cyberpunk_Wall_Sign';
    sign.frustumCulled = false;
    const signPalette = [0x2ad0ff, 0x2ad0ff, 0xff3d9d, 0xffc23d, 0x18f0d0, 0x8b5cff];
    signSpecs.forEach((sp, i) => {
      pos.set(sp.x, sp.y, sp.z);
      q.setFromAxisAngle(yAxis, sp.yaw);
      scl.set(1, sp.h, 1);
      m.compose(pos, q, scl);
      sign.setMatrixAt(i, m);
      sign.setColorAt(i, col.setHex(signPalette[(rng() * signPalette.length) | 0]));
    });
    sign.instanceMatrix.needsUpdate = true;
    if (sign.instanceColor) sign.instanceColor.needsUpdate = true;
    sign.castShadow = false;
    sign.receiveShadow = false;
    group.add(sign);
  }

  // ---- 全息广告塔（原「树」位）----
  // 造型语言必须换掉：只要地图上还长着树，玩家第一眼就是"峡谷"而不是"夜城"。
  // 保留 trunks / trees 两个变量名，下游阴影遍历与回退逻辑不用改。
  // 结构 = 金属桁架 + 逐层背板(框) + 发光屏。三层分离是"广告位"能读出来的关键：
  // 只有发光屏没有背板，从远处看就是一块飘着的色纸。
  const poleGeo = new THREE.BoxGeometry(0.42, 1, 0.42);
  const panelGeo = new THREE.BoxGeometry(1, 1, 0.20);
  const frameGeo = new THREE.BoxGeometry(1, 1, 0.16);
  const trunks = new THREE.InstancedMesh(
    poleGeo,
    new THREE.MeshStandardMaterial({ color: 0x3a4655, roughness: .62, metalness: .10 }),
    Math.max(1, treeCells.length),
  );
  const frames = new THREE.InstancedMesh(
    frameGeo,
    new THREE.MeshStandardMaterial({ color: 0x6b7c92, roughness: .55, metalness: .12 }),
    treeCells.length * 4,
  );
  const trees = new THREE.InstancedMesh(
    panelGeo,
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    treeCells.length * 4,
  );
  // 青是夜城主色，品红/紫/黄只做点缀；等比例出现会让画面变成彩虹。
  const adPalette = [0x2ad0ff, 0x2ad0ff, 0x2ad0ff, 0x18f0d0, 0xff3d9d, 0x8b5cff, 0xffc23d];
  let ti = 0;
  let tri = 0;
  for (const [cx, cz, h] of treeCells) {
    const tall = rng() < 0.35;
    const layers = sidePresentation ? 1 : 2;
    const baseR = sidePresentation ? 0.85 + rng() * 0.35 : (tall ? 1.05 + rng() * 0.45 : 1.7 + rng() * 0.85);
    const poleH = sidePresentation ? 2.5 + rng() * 0.45 : (tall ? 7.4 : 5.8) + rng() * 2.2;
    const x = cx2w(cx), z = cx2w(cz);
    pos.set(x, h + poleH * .5, z);
    q.setFromAxisAngle(yAxis, rng() * 6.28);
    scl.set(1, poleH, 1);
    m.compose(pos, q, scl);
    trunks.setMatrixAt(tri, m);
    tri++;
    const tint = adPalette[(rng() * adPalette.length) | 0];
    // 屏幕统一朝向地图中心：随机朝向会让整片塔读成散落的纸片。
    const faceYaw = Math.atan2(-x, -z);
    const nx = Math.sin(faceYaw), nz = Math.cos(faceYaw);
    for (let l = 0; l < layers; l++) {
      const w = baseR * (1.35 - l * 0.14);
      const ph = sidePresentation ? 0.7 + rng() * 0.2 : (tall ? 1.55 : 1.35) + rng() * 0.45;
      const py = h + poleH * .54 + (l - (layers - 1) / 2) * (ph + 0.34);
      q.setFromAxisAngle(yAxis, faceYaw);
      // 背板：比屏大 10%，沿法线后移，形成一圈可见的金属边
      pos.set(x - nx * 0.17, py, z - nz * 0.17);
      scl.set(w * 1.10, ph * 1.08, 1);
      m.compose(pos, q, scl);
      frames.setMatrixAt(ti, m);
      pos.set(x, py, z);
      scl.set(w, ph, 1);
      m.compose(pos, q, scl);
      trees.setMatrixAt(ti, m);
      // 同塔同色系，只做明度微差；避免一塔彩虹
      trees.setColorAt(ti, col.setHex(tint).offsetHSL(0, 0, (rng() - 0.5) * 0.10));
      ti++;
    }
  }
  // 多余实例隐藏
  const zeroTree = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = ti; i < treeCells.length * 4; i++) {
    trees.setMatrixAt(i, zeroTree);
    frames.setMatrixAt(i, zeroTree);
  }
  trunks.count = tri;
  trunks.instanceMatrix.needsUpdate = true;
  if (trunks.instanceColor) trunks.instanceColor.needsUpdate = true;
  frames.frustumCulled = false;
  frames.instanceMatrix.needsUpdate = true;
  trees.frustumCulled = false;
  if (trees.instanceColor) trees.instanceColor.needsUpdate = true;
  trunks.frustumCulled = false;
  group.add(trunks, frames, trees);
  world.natureFallbacks.push(trunks, frames, trees);

  // ---- 草丛 ----
  const visited = new Uint8Array(N * N);
  const bushGeo = new THREE.SphereGeometry(.5, 12, 9);
  for (let cz = 0; cz < N; cz++) {
    for (let cx = 0; cx < N; cx++) {
      const start = idx(cx, cz);
      if (grid[start] !== T.BUSH || visited[start]) continue;
      const cells = [];
      const stack = [start];
      visited[start] = 1;
      while (stack.length) {
        const cur = stack.pop();
        cells.push(cur);
        const x = cur % N, z = (cur / N) | 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x2 = x + dx, z2 = z + dz;
          if (!inGrid(x2, z2)) continue;
          const ni = idx(x2, z2);
          if (grid[ni] === T.BUSH && !visited[ni]) {
            visited[ni] = 1;
            stack.push(ni);
          }
        }
      }
      const geos = [];
      let sx = 0, sz = 0;
      for (const ci of cells) {
        const x = cx2w(ci % N), z = cx2w((ci / N) | 0);
        sx += x;
        sz += z;
        for (let k = 0; k < 4; k++) {
          const r = 1.25 + rng() * .72;
          const h = .82 + rng() * .52;
          const g = bushGeo.clone();
          const mm = new THREE.Matrix4();
          q.setFromAxisAngle(yAxis, rng() * 6.28);
          pos.set(x + (rng() - 0.5) * CS * .52, h * .86, z + (rng() - 0.5) * CS * .52);
          scl.set(r, h * 1.3, r * (0.78 + rng() * .32));
          mm.compose(pos, q, scl);
          g.applyMatrix4(mm);
          geos.push(g);
        }
      }
      const merged = mergeGeometries(geos);
      geos.forEach((g) => g.dispose());
      // 草丛的玩法语义是「可藏身的遮蔽物」。夜城里对得上的实体是地下管网泄漏的蒸汽团，
      // 所以保留球团形状（隐身判定半径不变），只把颜色换成冷青灰、透明度压低做雾感，
      // 并给一点自发光，让它在霓虹环境里不会变成一团死黑。
      const mat = new THREE.MeshLambertMaterial({
        color: new THREE.Color('#2a5560').offsetHSL((rng() - 0.5) * 0.02, 0, (rng() - 0.5) * 0.05),
        emissive: new THREE.Color('#0b2a30'),
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(merged, mat);
      if (sidePresentation) {
        // Render gameplay bushes as low vapor banks in the side-on stage so
        // they remain recognizable cover without hiding the hero silhouette.
        mesh.scale.y = 0.34;
        mesh.position.y = -0.05;
        mat.opacity = 0.5;
      }
      group.add(mesh);
      let radius = 0;
      const ax = sx / cells.length, az = sz / cells.length;
      for (const ci of cells) radius = Math.max(radius, Math.hypot(cx2w(ci % N) - ax, cx2w((ci / N) | 0) - az));
      world.bushClusters.push({ mesh, mat, x: ax, z: az, radius: radius + 2.5, opacity: 0.72 });
    }
  }

  // ---- 基地：泉水平台与水晶 ----
  const makePlatform = (x, z, color) => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.8, 0.35, 40), new THREE.MeshLambertMaterial({ color: 0x2b3442 }));
    base.position.y = 0.17;
    const ring = new THREE.Mesh(new THREE.RingGeometry(4.6, 5.6, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.38;
    const inner = new THREE.Mesh(new THREE.CircleGeometry(4.6, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18 }));
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 0.37;
    g.add(base, ring, inner);
    g.position.set(x, 0, z);
    group.add(g);
    const isEnemyFountain = color === 0xff5a4a;
    if (isEnemyFountain) world.fountains.push({ mesh: g, x, z });
  };
  makePlatform(mapInfo.extractions.blueFountain.x, mapInfo.extractions.blueFountain.z, 0x4aa8ff);
  makePlatform(mapInfo.extractions.enemyFountain.x, mapInfo.extractions.enemyFountain.z, 0xff5a4a);

  for (const cr of mapInfo.crystals) {
    const g = new THREE.Group();
    const color = cr.team === 1 ? 0x4aa8ff : 0xff4a4a;
    const accent = cr.team === 1 ? 0x7ce8ff : 0xff9877;
    const stone = new THREE.MeshStandardMaterial({ color: 0x343c49, roughness: .83, metalness: .12 });
    const edge = new THREE.MeshStandardMaterial({ color: 0x9ba8b5, roughness: .42, metalness: .58 });
    const crystal = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.15, roughness: .28, metalness: .12 });
    const trim = new THREE.MeshStandardMaterial({ color: accent, emissive: color, emissiveIntensity: .28, roughness: .38, metalness: .32 });
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(3.15, 3.55, .56, 12), stone); ped.position.y = .28;
    const step = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 3.1, .32, 12), edge); step.position.y = .72;
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(3.02, .09, 8, 48), trim); outerRing.rotation.x = -Math.PI / 2; outerRing.position.y = .91;
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(2.24, .045, 7, 48), edge); innerRing.rotation.x = -Math.PI / 2; innerRing.position.y = .96;
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(1.55, 1), crystal);
    gem.position.y = 3.15; gem.scale.set(.88, 1.55, .88);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.42, .07, 9, 40), trim); halo.position.y = 3.05; halo.rotation.x = -Math.PI / 2;
    g.add(ped, step, outerRing, innerRing, gem, halo);
    // Six faceted buttresses and four floating crystal shards give the Nexus
    // a readable silhouette from the MOBA camera without changing collision.
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3, x = Math.cos(a) * 2.75, z = Math.sin(a) * 2.75;
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(.29, .43, 2.6, 7), stone);
      pillar.position.set(x, 1.55, z); pillar.rotation.z = -Math.cos(a) * .12; pillar.rotation.x = Math.sin(a) * .12;
      const cap = new THREE.Mesh(new THREE.OctahedronGeometry(.43, 0), trim); cap.position.set(x, 2.95, z); cap.scale.y = 1.45;
      const collar = new THREE.Mesh(new THREE.TorusGeometry(.37, .045, 6, 16), edge); collar.position.set(x, 2.55, z); collar.rotation.x = Math.PI / 2;
      g.add(pillar, cap, collar);
    }
    const shards = [];
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(.48, 0), crystal);
      shard.position.set(Math.cos(a) * 1.85, 2.2 + (i % 2) * .48, Math.sin(a) * 1.85); shard.scale.set(.72, 1.45, .72);
      g.add(shard); shards.push(shard);
    }
    g.position.set(cr.x, 0, cr.z);
    group.add(g);
    world.crystals.push({ mesh: gem, baseY: 3.15, speed: .55, amp: .2 });
    for (const [i, shard] of shards.entries()) world.crystals.push({ mesh: shard, baseY: shard.position.y, speed: .8 + i * .08, amp: .12 });
    if (cr.team === 2) world.enemyBaseProps.push({ mesh: g, x: cr.x, z: cr.z });
  }

  // ---- 野区点缀：发光晶簇 ----
  const deco = [];
  const decoGeo = new THREE.OctahedronGeometry(0.6, 0);
  const decoMat = new THREE.MeshLambertMaterial({ color: 0x8a5cff, emissive: 0x5a2cff, emissiveIntensity: 0.9, flatShading: true });
  for (const r of mapInfo.rooms) {
    if (r.pit) continue;
    for (let k = 0; k < 3; k++) {
      const a = rng() * Math.PI * 2;
      const rad = r.r + 1.2;
      const x = cx2w(r.cx) + Math.cos(a) * rad * CS;
      const z = cx2w(r.cz) + Math.sin(a) * rad * CS;
      const cx = Math.floor((x + HALF) / CS), cz = Math.floor((z + HALF) / CS);
      if (inGrid(cx, cz) && grid[idx(cx, cz)] === T.WALL) deco.push([x, z]);
    }
  }
  const decoMesh = new THREE.InstancedMesh(decoGeo, decoMat, Math.max(1, deco.length));
  deco.forEach(([x, z], i) => {
    pos.set(x, 4.6 + rng() * 0.8, z);
    q.setFromAxisAngle(yAxis, rng() * 6.28);
    scl.set(1 + rng(), 1.6 + rng() * 1.5, 1 + rng());
    m.compose(pos, q, scl);
    decoMesh.setMatrixAt(i, m);
  });
  decoMesh.count = deco.length;
  decoMesh.frustumCulled = false;
  group.add(decoMesh);

  // ---- 阴影（threejs-materials-lighting 的第三个开关）----
  // 地面只接收；墙体/树/晶簇/平台既投影也接收；水面与半透明贴花不参与。
  group.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (!m) return;
    o.receiveShadow = true;
    const solid = !m.transparent || m.opacity > 0.6;
    o.castShadow = solid && o !== ground && o !== groundDetail && o !== water;
  });

  scene.add(group);
  // 赛博朋克化后不再加载 quaternius 自然资产（岩石/阔叶树/针叶树）。
  // 程序化网格现在是最终形态：预制混凝土体块 + 全息广告塔，
  // 把自然资产挂回来会让画面立刻退回"被霓虹装饰的森林"。
  world.natureTreePlacements = [];
  return world;
}

// Side-view presentation is a dedicated playable cross-section. Keep the
// authoritative tile grid/collision untouched here; Raid opens a lane in that
// grid and places gameplay objects along it before calling this renderer pass.
export function setWorldSideLane(laneZ = 0) {
  if (!world.group) return null;
  for (const child of world.group.children) child.visible = false;
  world.bushClusters = [];
  world.fountains = [];
  world.enemyBaseProps = [];
  world.crystals = [];
  world.natureFallbacks = [];

  const stage = new THREE.Group();
  stage.name = 'CyberpunkSideStage';
  const length = HALF * 2 - 20;
  const depth = 12.4;
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(length, 0.46, depth + 0.9),
    new THREE.MeshStandardMaterial({ color: 0x111c2b, emissive: 0x071421, emissiveIntensity: 0.9, roughness: 0.82, metalness: 0.22 }),
  );
  base.position.set(0, -0.24, laneZ);
  base.receiveShadow = true;
  stage.add(base);

  const groundMap = new THREE.TextureLoader().load('/assets/ai-generated/tiles/iso-ground-base-1254.png');
  world.sideStageTexture = groundMap;
  groundMap.colorSpace = THREE.SRGBColorSpace;
  groundMap.wrapS = groundMap.wrapT = THREE.RepeatWrapping;
  groundMap.repeat.set(length / 10, depth / 4);
  groundMap.anisotropy = 8;
  const walkSurface = new THREE.Mesh(
    new THREE.PlaneGeometry(length, depth),
    new THREE.MeshStandardMaterial({ map: groundMap, color: 0x9aaabd, roughness: 0.68, metalness: 0.2, emissive: 0x0b1622, emissiveIntensity: 0.4 }),
  );
  walkSurface.rotation.x = -Math.PI / 2;
  walkSurface.position.set(0, 0.006, laneZ);
  walkSurface.receiveShadow = true;
  stage.add(walkSurface);

  const rail = (z, color, width = 0.09) => {
    const material = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(length, 0.045, width), material);
    strip.position.set(0, 0.035, laneZ + z);
    stage.add(strip);
  };
  rail(-depth / 2 + 0.12, 0x24d9ff);
  rail(depth / 2 - 0.12, 0xff4aa2);
  const lips = new THREE.MeshStandardMaterial({ color: 0x202d3b, emissive: 0x081624, emissiveIntensity: 0.5, metalness: 0.48, roughness: 0.58 });
  for (const side of [-1, 1]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(length, 0.16, 0.22), lips);
    curb.position.set(0, -0.01, laneZ + side * (depth / 2 + 0.24));
    stage.add(curb);
  }
  world.group.add(stage);
  world.sideStage = stage;
  return stage;
}

export function disposeWorldSideLane() {
  if (world.sideStageTexture) world.sideStageTexture.dispose();
  world.sideStageTexture = null;
  world.sideStage = null;
}

export function updateWorld(dt, px, pz, isVisible = null) {
  world.time += dt;
  if (world.water) {
    const t = world.water.material.map;
    t.offset.x = (world.time * 0.012) % 1;
    t.offset.y = (world.time * 0.03) % 1;
  }
  for (const c of world.crystals) {
    c.mesh.rotation.y += dt * (c.speed || .6);
    c.mesh.rotation.x += dt * .11;
    c.mesh.position.y = c.baseY + Math.sin(world.time * 1.4 + c.baseY) * (c.amp || .25);
  }
  for (const prop of [...world.fountains, ...world.enemyBaseProps]) {
    if (isVisible) prop.mesh.visible = isVisible(prop.x, prop.z);
  }
  for (const b of world.bushClusters) {
    const near = Math.hypot(px - b.x, pz - b.z) < b.radius + 2;
    // 贴近时蒸汽散开（0.72 → 0.14），保证不会挡住自己角色与拾取物
    const target = near ? 0.14 : 0.72;
    if (Math.abs(b.opacity - target) > 0.005) {
      b.opacity += (target - b.opacity) * Math.min(1, dt * 8);
      b.mat.opacity = b.opacity;
    }
  }
}

// ---------- 小地图底图 ----------
export function paintMinimapBase(canvas) {
  const size = canvas.width;
  const ctx = canvas.getContext('2d');
  const cp = size / N;
  const cols = {
    [T.GROUND]: '#22303d',
    [T.BUSH]: '#1c3a42',
    [T.LANE]: '#3c5266',
    [T.RIVER]: '#12454d',
    [T.WALL]: '#0e141c',
  };
  for (let cz = 0; cz < N; cz++) {
    for (let cx = 0; cx < N; cx++) {
      const i = idx(cx, cz);
      const t = grid[i];
      if (t === T.BASE) ctx.fillStyle = zone[i] === 1 ? '#2a5f9e' : '#9e2a52';
      else ctx.fillStyle = cols[t];
      ctx.fillRect(cx * cp, cz * cp, cp + 0.5, cp + 0.5);
    }
  }
}
