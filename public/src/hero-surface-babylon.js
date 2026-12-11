import { Color3, PBRMaterial, VertexBuffer } from '@babylonjs/core';

// Smooth noisy projected vertex color without changing the sculpt silhouette or
// the original material regions. Neighbor averaging follows the actual mesh graph.
export function cleanHeroVertexColors(scene, meshes, { passes = 5, blend = 0.28, gamma = 0.92 } = {}) {
  let changedMeshes = 0;
  let vertexCount = 0;
  for (const mesh of meshes || []) {
    const source = mesh.getVerticesData(VertexBuffer.ColorKind);
    const indices = mesh.getIndices();
    const count = mesh.getTotalVertices?.() || 0;
    if (!source || !indices?.length || !count) continue;
    const components = source.length / count;
    if (components !== 3 && components !== 4) continue;
    const topology = Array.from({ length: count }, () => new Set());
    const neighbors = Array.from({ length: count }, () => new Set());
    // Keep painted armor, skin and cloth boundaries crisp. The old filter
    // averaged every edge repeatedly, washing the palette into gray smears.
    const closeColors = (a, b) => {
      const ai = a * components, bi = b * components;
      const dr = source[ai] - source[bi], dg = source[ai + 1] - source[bi + 1], db = source[ai + 2] - source[bi + 2];
      return dr * dr + dg * dg + db * db < 0.075;
    };
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      topology[a].add(b); topology[b].add(a);
      topology[b].add(c); topology[c].add(b);
      topology[c].add(a); topology[a].add(c);
    }
    // Projected vertex paint can contain isolated high-contrast flecks. A
    // local color medoid removes those outliers while selecting an existing
    // neighboring color, so hard palette boundaries do not become gray.
    const colors = new Float32Array(source);
    for (let vertex = 0; vertex < count; vertex++) {
      const adjacent = topology[vertex];
      if (adjacent.size < 3) continue;
      const candidates = [vertex, ...adjacent];
      let medoid = vertex, best = Infinity;
      for (const candidate of candidates) {
        const ci = candidate * components;
        let score = 0;
        for (const other of candidates) {
          const oi = other * components;
          const dr = source[ci] - source[oi], dg = source[ci + 1] - source[oi + 1], db = source[ci + 2] - source[oi + 2];
          score += dr * dr + dg * dg + db * db;
        }
        if (score < best) { best = score; medoid = candidate; }
      }
      const i = vertex * components, mi = medoid * components;
      const dr = source[i] - source[mi], dg = source[i + 1] - source[mi + 1], db = source[i + 2] - source[mi + 2];
      if (dr * dr + dg * dg + db * db > 0.075) {
        for (let channel = 0; channel < components; channel++) colors[i + channel] = source[i + channel] * 0.35 + source[mi + channel] * 0.65;
      }
    }
    for (let vertex = 0; vertex < count; vertex++) {
      for (const other of topology[vertex]) if (other > vertex && closeColors(vertex, other)) {
        neighbors[vertex].add(other); neighbors[other].add(vertex);
      }
    }
    let smoothed = colors;
    for (let pass = 0; pass < passes; pass++) {
      const next = new Float32Array(smoothed.length);
      for (let vertex = 0; vertex < count; vertex++) {
        const begin = vertex * components;
        const adjacent = neighbors[vertex];
        if (!adjacent.size) {
          for (let channel = 0; channel < components; channel++) next[begin + channel] = smoothed[begin + channel];
          continue;
        }
        const sum = new Float32Array(components);
        for (const other of adjacent) for (let channel = 0; channel < components; channel++) {
          sum[channel] += smoothed[other * components + channel];
        }
        for (let channel = 0; channel < components; channel++) {
          next[begin + channel] = smoothed[begin + channel] * (1 - blend) + (sum[channel] / adjacent.size) * blend;
        }
      }
      smoothed = next;
    }
    if (gamma !== 1) for (let i = 0; i < smoothed.length; i += components) {
      for (let channel = 0; channel < 3; channel++) smoothed[i + channel] = Math.pow(Math.max(0, smoothed[i + channel]), gamma);
    }
    mesh.setVerticesData(VertexBuffer.ColorKind, smoothed, false, components);
    changedMeshes++;
    vertexCount += count;
  }
  if (!changedMeshes) return { meshes: 0, vertices: 0, material: null };
  const material = new PBRMaterial('Hero_Smoothed_HandPainted_Surface', scene);
  material.albedoColor = Color3.White();
  material.useVertexColors = true;
  material.metallic = 0.05;
  material.roughness = 0.86;
  material.directIntensity = 0.92;
  material.environmentIntensity = 0.20;
  for (const mesh of meshes) if (mesh.getVerticesData(VertexBuffer.ColorKind)) mesh.material = material;
  return { meshes: changedMeshes, vertices: vertexCount, material: material.name };
}
