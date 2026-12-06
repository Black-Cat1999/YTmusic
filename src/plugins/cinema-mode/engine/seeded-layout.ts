/* oxlint-disable @stylistic/no-mixed-operators */
export interface StarNode {
  wordIndex: number;
  text: string;
  nx: number;
  ny: number;
  x: number;
  y: number;
  labelBelow: boolean;
  baseRadius: number;
  driftPhaseX: number;
  driftPhaseY: number;
  driftSpeed: number;
  sizeBias: number;
}

export interface ConstellationEdge {
  from: number;
  to: number;
  isPathEdge: boolean;
}

export interface ConstellationLayout {
  lineIndex: number;
  nodes: StarNode[];
  edges: ConstellationEdge[];
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates deterministic constellation node coordinates and sparse edges
 * for a lyric line. Nodes progress in reading order with organic vertical
 * arcs and label collision avoidance.
 */
export function buildConstellationLayout(
  lineIndex: number,
  words: readonly string[],
  width: number,
  height: number,
): ConstellationLayout {
  const safeWords = words.slice(0, 28);
  const count = safeWords.length;
  if (count === 0) {
    return { lineIndex, nodes: [], edges: [] };
  }

  const seed = hashString(`${String(lineIndex)}::${safeWords.join('|')}`);
  const rand = createSeededRng(seed);

  const marginX = Math.max(76, width * 0.12);
  const usableW = Math.max(120, width - marginX * 2);
  // Keep constellation lyrics cleanly in the top/upper zone away from bottom-right artwork
  const minY = Math.max(54, height * 0.1);
  const maxY = Math.max(minY + 110, height * 0.56);
  const usableH = maxY - minY;

  const phase = rand() * Math.PI * 2;
  const waveCycles = 0.8 + rand() * 1.1;
  const verticalBias = (rand() - 0.5) * 0.22;

  const nodes: StarNode[] = safeWords.map((word, index) => {
    const t = count === 1 ? 0.5 : index / (count - 1);
    const jitterX = count === 1 ? 0 : (rand() - 0.5) * (0.38 / count);
    const nxRaw = 0.13 + t * 0.74 + jitterX;
    const nx = Math.max(0.11, Math.min(0.89, nxRaw));

    const wave = Math.sin(phase + t * Math.PI * 2 * waveCycles) * 0.28;
    const micro = (rand() - 0.5) * 0.28;
    const nyNorm = Math.max(
      0.08,
      Math.min(0.92, 0.5 + wave + verticalBias * (t - 0.5) + micro),
    );

    const x = marginX + ((nx - 0.11) / 0.78) * usableW;
    const y = minY + nyNorm * usableH;

    return {
      wordIndex: index,
      text: word,
      nx,
      ny: nyNorm,
      x,
      y,
      labelBelow: index % 2 === 0 ? nyNorm < 0.65 : nyNorm < 0.35,
      baseRadius: 2.8 + rand() * 1.2,
      driftPhaseX: rand() * Math.PI * 2,
      driftPhaseY: rand() * Math.PI * 2,
      driftSpeed: 0.75 + rand() * 1.1,
      sizeBias: 0.84 + rand() * 0.34,
    };
  });

  for (let pass = 0; pass < 14; pass += 1) {
    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i];
      if (!a) continue;
      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = nodes[j];
        if (!b) continue;

        const minDx = Math.max(82, (a.text.length + b.text.length) * 6.2 + 34);
        const minDy = 58;
        const dx = b.x - a.x;
        const dy = b.y - a.y;

        if (Math.abs(dx) < minDx && Math.abs(dy) < minDy) {
          const pushY = (dy >= 0 ? 1 : -1) * ((minDy - Math.abs(dy)) * 0.45);
          a.y = Math.max(minY, Math.min(maxY, a.y - pushY));
          b.y = Math.max(minY, Math.min(maxY, b.y + pushY));

          if (Math.abs(b.y - a.y) < minDy * 0.85) {
            a.labelBelow = a.y < b.y ? false : true;
            b.labelBelow = !a.labelBelow;
          }
        }
      }
    }
  }

  for (const node of nodes) {
    node.nx = width > 0 ? node.x / width : 0.5;
    node.ny = height > 0 ? node.y / height : 0.5;
  }

  const edges: ConstellationEdge[] = [];
  const edgeKeys = new Set<string>();
  const degree = new Array<number>(count).fill(0);

  const addEdge = (u: number, v: number, isPathEdge: boolean) => {
    const a = Math.min(u, v);
    const b = Math.max(u, v);
    const key = `${String(a)}-${String(b)}`;
    if (edgeKeys.has(key)) {
      return;
    }
    edgeKeys.add(key);
    degree[a] = (degree[a] ?? 0) + 1;
    degree[b] = (degree[b] ?? 0) + 1;
    edges.push({ from: u, to: v, isPathEdge });
  };

  for (let i = 1; i < count; i += 1) {
    addEdge(i - 1, i, true);
  }

  const maxSpan = Math.hypot(width, height) * 0.28;
  for (let i = 0; i < count; i += 1) {
    const src = nodes[i];
    if (!src) continue;

    let bestTarget = -1;
    let bestDist = Infinity;

    for (let j = 0; j < count; j += 1) {
      if (Math.abs(i - j) <= 1) continue;
      if ((degree[j] ?? 0) >= 3) continue;
      const dst = nodes[j];
      if (!dst) continue;
      const dist = Math.hypot(dst.x - src.x, dst.y - src.y);
      if (dist < maxSpan && dist < bestDist) {
        bestDist = dist;
        bestTarget = j;
      }
    }

    if (bestTarget !== -1 && (degree[i] ?? 0) < 3) {
      addEdge(i, bestTarget, false);
    }
  }

  return { lineIndex, nodes, edges };
}

export function rescaleLayout(
  layout: ConstellationLayout,
  width: number,
  height: number,
): ConstellationLayout {
  return {
    ...layout,
    nodes: layout.nodes.map((node) => ({
      ...node,
      x: node.nx * width,
      y: node.ny * height,
    })),
  };
}
