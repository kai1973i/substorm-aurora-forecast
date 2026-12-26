/**
 * Frozen v5 substorm-onset boosters (LightGBM text models, XGBoost JSON models)
 * and their piecewise-linear isotonic calibrators. Pure TypeScript evaluation, no
 * WebAssembly and no backend: the six model files and `live_models.json` are fetched from
 * `public/models/substorm-onset/` at runtime.
 *
 * Parity checks against the Python reference live in `tests/substorm-onset.test.ts`
 * (including NaN routing and piecewise calibration). Both evaluators receive float32
 * features and return the raw margin / calibrated probability separately.
 */

import {
  ONSET_FEATURE_COLUMNS,
  ONSET_HORIZONS,
  ONSET_MODEL_NAMES,
  type OnsetHorizon,
  type OnsetModelName,
} from './substorm-onset-features.ts';

export interface LightGbmTree {
  splitFeature: Int32Array;
  threshold: Float64Array;
  decisionType: Int32Array;
  leftChild: Int32Array;
  rightChild: Int32Array;
  leafValue: Float64Array;
}

export interface LightGbmBooster {
  featureNames: string[];
  trees: LightGbmTree[];
}

export interface XgbTree {
  leftChildren: Int32Array;
  rightChildren: Int32Array;
  splitIndices: Int32Array;
  splitConditions: Float64Array;
  defaultLeft: Uint8Array;
}

export interface XgbBooster {
  featureNames: string[];
  trees: XgbTree[];
  /** logit(base_score) */
  baseMargin: number;
}

export interface OnsetCalibrator {
  method: string;
  scores: number[];
  fitted: number[];
  [key: string]: unknown;
}

export interface OnsetModelHorizonEntry {
  model_file: string;
  thresholds: Record<string, number>;
  calibration: {
    method?: string;
    calibrator: OnsetCalibrator;
    [key: string]: unknown;
  };
}

export interface OnsetModelManifest {
  feature_columns: string[];
  horizons_minutes: number[];
  model_names: string[];
  models: Record<
    string,
    {
      label?: string;
      format?: string;
      horizons: Record<string, OnsetModelHorizonEntry>;
    }
  >;
  [key: string]: unknown;
}

export interface OnsetModelSet {
  manifest: OnsetModelManifest;
  featureColumns: readonly string[];
  lightgbm: Record<OnsetHorizon, LightGbmBooster>;
  xgboost: Record<OnsetHorizon, XgbBooster>;
}

export interface OnsetPredictionCell {
  raw: number;
  probability: number;
  thresholds: Readonly<Record<string, number>>;
}

export type OnsetModelPredictions = Record<OnsetModelName, Record<OnsetHorizon, OnsetPredictionCell>>;

export const ONSET_MODEL_LABELS: Readonly<Record<OnsetModelName, string>> = {
  lightgbm: 'LightGBM',
  xgboost: 'XGBoost',
};

function assertHorizon(value: number, context: string): OnsetHorizon {
  if (value !== 15 && value !== 30 && value !== 60) {
    throw new Error(`${context}: unerwarteter Horizont ${value}.`);
  }
  return value;
}

function assertModelName(value: string, context: string): OnsetModelName {
  if (value !== 'lightgbm' && value !== 'xgboost') {
    throw new Error(`${context}: unerwartetes Modell ${value}.`);
  }
  return value;
}

/** Parse a LightGBM number token; LightGBM writes infinite thresholds as `inf`/`-inf`. */
function parseLightGbmFloat(token: string, context: string): number {
  const normalized = token.trim().toLowerCase();
  if (normalized === 'inf' || normalized === '+inf' || normalized === 'infinity' || normalized === '+infinity') {
    return Number.POSITIVE_INFINITY;
  }
  if (normalized === '-inf' || normalized === '-infinity') {
    return Number.NEGATIVE_INFINITY;
  }
  const value = Number.parseFloat(token);
  if (Number.isNaN(value)) {
    throw new Error(`LightGBM-${context} ist keine gültige Zahl: ${token}.`);
  }
  return value;
}

/** Parse a LightGBM v4 text model (only the fields required for tree evaluation). */
export function parseLightGbmModel(text: string): LightGbmBooster {
  const lines = text.split(/\r?\n/);
  let featureNames: string[] = [];
  const trees: LightGbmTree[] = [];
  let current: Record<string, string> | null = null;
  const wanted = new Set(['num_leaves', 'split_feature', 'threshold', 'decision_type', 'left_child', 'right_child', 'leaf_value']);

  const flush = (): void => {
    if (!current) return;
    const field = (key: string): string => {
      const value = current![key];
      if (value === undefined) throw new Error(`LightGBM-Baum unvollständig: ${key} fehlt.`);
      return value;
    };
    const numLeaves = Number.parseInt(field('num_leaves'), 10);
    const splitFeatureTokens = field('split_feature').trim().split(/\s+/).filter(Boolean);
    const thresholdTokens = field('threshold').trim().split(/\s+/).filter(Boolean);
    const decisionTokens = field('decision_type').trim().split(/\s+/).filter(Boolean);
    const leftTokens = field('left_child').trim().split(/\s+/).filter(Boolean);
    const rightTokens = field('right_child').trim().split(/\s+/).filter(Boolean);
    const leafTokens = field('leaf_value').trim().split(/\s+/).filter(Boolean);
    const internal = numLeaves - 1;
    if (
      splitFeatureTokens.length !== internal ||
      thresholdTokens.length !== internal ||
      decisionTokens.length !== internal ||
      leftTokens.length !== internal ||
      rightTokens.length !== internal ||
      leafTokens.length !== numLeaves
    ) {
      throw new Error(`LightGBM-Baum hat unerwartete Feldlängen (num_leaves=${numLeaves}).`);
    }
    const tree: LightGbmTree = {
      splitFeature: Int32Array.from(splitFeatureTokens, (v) => Number.parseInt(v, 10)),
      threshold: Float64Array.from(thresholdTokens, (v) => parseLightGbmFloat(v, 'Schwelle')),
      decisionType: Int32Array.from(decisionTokens, (v) => Number.parseInt(v, 10)),
      leftChild: Int32Array.from(leftTokens, (v) => Number.parseInt(v, 10)),
      rightChild: Int32Array.from(rightTokens, (v) => Number.parseInt(v, 10)),
      leafValue: Float64Array.from(leafTokens, (v) => parseLightGbmFloat(v, 'Blattwert')),
    };
    for (let i = 0; i < internal; i++) {
      if ((tree.decisionType[i] & 1) !== 0) {
        throw new Error('LightGBM-Kategorien werden von diesem Modell nicht unterstützt.');
      }
      for (const child of [tree.leftChild[i], tree.rightChild[i]]) {
        if (child >= internal || child < -numLeaves) {
          throw new Error(`LightGBM-Kindknoten außerhalb des Baums: ${child}.`);
        }
      }
      if (tree.splitFeature[i] < 0 || tree.splitFeature[i] >= featureNames.length) {
        throw new Error(`LightGBM-Feature-Index außerhalb der Featureliste: ${tree.splitFeature[i]}.`);
      }
    }
    trees.push(tree);
    current = null;
  };

  for (const line of lines) {
    if (line.startsWith('Tree=')) {
      flush();
      current = {};
      continue;
    }
    if (current) {
      const eq = line.indexOf('=');
      if (eq > 0) {
        const key = line.slice(0, eq);
        if (wanted.has(key)) current[key] = line.slice(eq + 1);
      }
      continue;
    }
    if (line.startsWith('feature_names=')) {
      featureNames = line.slice('feature_names='.length).trim().split(/\s+/).filter(Boolean);
    }
  }
  flush();
  if (trees.length === 0) throw new Error('LightGBM-Modell enthält keine Bäume.');
  return { featureNames, trees };
}

/** Raw margin of one LightGBM booster (`raw_score=True`), summing all tree leaves. */
export function evaluateLightGbm(booster: LightGbmBooster, features: readonly number[]): number {
  let total = 0;
  for (const tree of booster.trees) {
    let node = 0;
    for (let steps = 0; steps <= tree.splitFeature.length + 1; steps++) {
      const feature = tree.splitFeature[node];
      const threshold = tree.threshold[node];
      const decisionType = tree.decisionType[node];
      const value = features[feature];
      let goLeft: boolean;
      if (Number.isNaN(value)) {
        // Matches the LightGBM v4 predictor for the decision types present in this model
        // (2 = missing_type None/Zero default-left, 8 = NaN missing right, 10 = NaN missing left).
        const missingType = (decisionType >> 2) & 3;
        goLeft = missingType === 2 ? (decisionType & 2) !== 0 : 0 <= threshold;
      } else {
        goLeft = value <= threshold;
      }
      const child = goLeft ? tree.leftChild[node] : tree.rightChild[node];
      if (child < 0) {
        total += tree.leafValue[-child - 1];
        break;
      }
      node = child;
    }
  }
  return total;
}

/** Parse an XGBoost JSON model (gbtree, binary logistic) into typed tree arrays. */
export function parseXgbModel(text: string): XgbBooster {
  const parsed = JSON.parse(text) as {
    learner?: {
      feature_names?: string[];
      learner_model_param?: { base_score?: string | number };
      gradient_booster?: {
        name?: string;
        model?: {
          trees?: Array<{
            left_children: number[];
            right_children: number[];
            split_indices: number[];
            split_conditions: number[];
            default_left: number[];
            split_type?: number[];
          }>;
        };
      };
    };
  };
  const learner = parsed.learner;
  if (!learner || learner.gradient_booster?.name !== 'gbtree') {
    throw new Error('XGBoost-Modell ist kein gbtree-Booster.');
  }
  const rawBaseScore = learner.learner_model_param?.base_score;
  const baseText = typeof rawBaseScore === 'number' ? String(rawBaseScore) : String(rawBaseScore ?? '');
  const baseValue = Number.parseFloat(baseText.replace(/[[\]\s]/g, '').split(',')[0] ?? '');
  if (!Number.isFinite(baseValue) || baseValue <= 0 || baseValue >= 1) {
    throw new Error(`XGBoost base_score ungültig: ${baseText}.`);
  }
  const baseMargin = Math.log(baseValue / (1 - baseValue));
  const featureNames = Array.isArray(learner.feature_names) ? learner.feature_names.map(String) : [];
  const rawTrees = learner.gradient_booster.model?.trees;
  if (!Array.isArray(rawTrees) || rawTrees.length === 0) {
    throw new Error('XGBoost-Modell enthält keine Bäume.');
  }
  const trees: XgbTree[] = rawTrees.map((tree) => {
    const splitType = tree.split_type;
    if (Array.isArray(splitType) && splitType.some((t) => t !== 0)) {
      throw new Error('XGBoost-Kategorien werden von diesem Modell nicht unterstützt.');
    }
    const leftChildren = Int32Array.from(tree.left_children);
    const rightChildren = Int32Array.from(tree.right_children);
    const splitIndices = Int32Array.from(tree.split_indices);
    const splitConditions = Float64Array.from(tree.split_conditions);
    const defaultLeft = Uint8Array.from(tree.default_left);
    for (let i = 0; i < leftChildren.length; i++) {
      if (leftChildren[i] < 0) continue;
      if (splitIndices[i] < 0 || splitIndices[i] >= featureNames.length) {
        throw new Error(`XGBoost-Feature-Index außerhalb der Featureliste: ${splitIndices[i]}.`);
      }
    }
    return { leftChildren, rightChildren, splitIndices, splitConditions, defaultLeft };
  });
  return { featureNames, trees, baseMargin };
}

/** Raw margin of one XGBoost booster (`output_margin=True`). */
export function evaluateXgb(booster: XgbBooster, features: readonly number[]): number {
  let total = booster.baseMargin;
  for (const tree of booster.trees) {
    let node = 0;
    for (let steps = 0; steps <= tree.leftChildren.length; steps++) {
      const left = tree.leftChildren[node];
      if (left === -1) {
        total += tree.splitConditions[node];
        break;
      }
      const value = features[tree.splitIndices[node]];
      const goLeft = Number.isNaN(value) ? tree.defaultLeft[node] === 1 : value < tree.splitConditions[node];
      node = goLeft ? left : tree.rightChildren[node];
    }
  }
  return total;
}

/** Piecewise-linear isotonic calibration like `numpy.interp` (constant outside the knots). */
export function applyOnsetCalibrator(raw: number, calibrator: OnsetCalibrator): number {
  if (!Number.isFinite(raw)) return Number.NaN;
  const { scores, fitted } = calibrator;
  if (scores.length === 0 || scores.length !== fitted.length) {
    throw new Error('Kalibrator hat ungültige Stützstellen.');
  }
  if (raw <= scores[0]) return fitted[0];
  const last = scores.length - 1;
  if (raw >= scores[last]) return fitted[last];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (scores[mid] <= raw) lo = mid;
    else hi = mid;
  }
  const x0 = scores[lo];
  const x1 = scores[hi];
  if (x1 === x0) return fitted[lo];
  const t = (raw - x0) / (x1 - x0);
  return fitted[lo] + t * (fitted[hi] - fitted[lo]);
}

function validateCalibrator(calibrator: unknown, context: string): OnsetCalibrator {
  const c = calibrator as Partial<OnsetCalibrator> | null;
  if (!c || c.method !== 'isotonic_linear' || !Array.isArray(c.scores) || !Array.isArray(c.fitted)) {
    throw new Error(`${context}: Kalibrator wird nicht unterstützt (erwartet isotonic_linear).`);
  }
  if (c.scores.length === 0 || c.scores.length !== c.fitted.length) {
    throw new Error(`${context}: Kalibrator hat ungültige Stützstellen.`);
  }
  for (let i = 0; i < c.scores.length; i++) {
    const score = c.scores[i];
    const fitted = c.fitted[i];
    if (!Number.isFinite(score) || !Number.isFinite(fitted)) {
      throw new Error(`${context}: Kalibrator enthält nicht-finite Werte.`);
    }
    if (i > 0 && (score < c.scores[i - 1] || fitted < c.fitted[i - 1])) {
      throw new Error(`${context}: Kalibrator-Stützstellen sind nicht monoton sortiert.`);
    }
  }
  return c as OnsetCalibrator;
}

/** Validate the manifest and its feature contract, returning a normative copy. */
export function parseOnsetManifest(text: string, expectedFeatureColumns: readonly string[] = ONSET_FEATURE_COLUMNS): OnsetModelManifest {
  const parsed = JSON.parse(text) as Partial<OnsetModelManifest> | null;
  if (!parsed || typeof parsed !== 'object') throw new Error('Substurm-Onset-Manifest ist kein JSON-Objekt.');
  const featureColumns = parsed.feature_columns;
  if (!Array.isArray(featureColumns) || featureColumns.length !== expectedFeatureColumns.length) {
    throw new Error(`Substurm-Onset-Manifest: erwartet ${expectedFeatureColumns.length} Feature-Spalten.`);
  }
  for (let i = 0; i < expectedFeatureColumns.length; i++) {
    if (featureColumns[i] !== expectedFeatureColumns[i]) {
      throw new Error(`Substurm-Onset-Manifest: Feature ${i} ist ${String(featureColumns[i])}, erwartet ${expectedFeatureColumns[i]}.`);
    }
  }
  const modelNames = parsed.model_names;
  const horizons = parsed.horizons_minutes;
  if (!Array.isArray(modelNames) || !Array.isArray(horizons)) {
    throw new Error('Substurm-Onset-Manifest: model_names oder horizons_minutes fehlen.');
  }
  if (modelNames.length !== ONSET_MODEL_NAMES.length || ONSET_MODEL_NAMES.some((m) => !modelNames.includes(m))) {
    throw new Error('Substurm-Onset-Manifest: unerwartete Modellliste.');
  }
  if (horizons.length !== ONSET_HORIZONS.length || ONSET_HORIZONS.some((h) => !horizons.includes(h))) {
    throw new Error('Substurm-Onset-Manifest: unerwartete Horizontliste.');
  }
  if (!parsed.models || typeof parsed.models !== 'object') throw new Error('Substurm-Onset-Manifest: models fehlt.');
  for (const modelName of ONSET_MODEL_NAMES) {
    const model = parsed.models[modelName];
    if (!model || !model.horizons) throw new Error(`Substurm-Onset-Manifest: Modell ${modelName} fehlt.`);
    for (const horizon of ONSET_HORIZONS) {
      const entry = model.horizons[String(horizon)];
      if (!entry || typeof entry.model_file !== 'string' || !entry.calibration) {
        throw new Error(`Substurm-Onset-Manifest: ${modelName}/h${horizon} unvollständig.`);
      }
      if (!entry.thresholds || typeof entry.thresholds !== 'object') {
        throw new Error(`Substurm-Onset-Manifest: Schwellen für ${modelName}/h${horizon} fehlen.`);
      }
      if (entry.calibration.method !== undefined && entry.calibration.method !== 'isotonic_linear') {
        throw new Error(`${modelName}/h${horizon}: Kalibriermethode ${String(entry.calibration.method)} wird nicht unterstützt.`);
      }
      entry.calibration = {
        ...entry.calibration,
        calibrator: validateCalibrator(entry.calibration.calibrator, `${modelName}/h${horizon}`),
      };
    }
  }
  return parsed as OnsetModelManifest;
}

function validateFeatureNames(actual: readonly string[], expected: readonly string[], context: string): void {
  if (actual.length !== expected.length || actual.some((name, i) => name !== expected[i])) {
    throw new Error(`${context}: Feature-Namen stimmen nicht mit dem Manifest überein.`);
  }
}

/** Parse the manifest plus the six model texts into a ready-to-run model set. */
export function parseOnsetModelBundle(
  manifestText: string,
  modelTexts: ReadonlyMap<string, string> | Readonly<Record<string, string>>,
): OnsetModelSet {
  const manifest = parseOnsetManifest(manifestText);
  const expected = manifest.feature_columns;
  const textFor = (fileName: string): string => {
    const value = modelTexts instanceof Map ? modelTexts.get(fileName) : (modelTexts as Record<string, string>)[fileName];
    if (typeof value !== 'string') throw new Error(`Substurm-Onset-Modelltext fehlt: ${fileName}`);
    return value;
  };
  const lightgbm = {} as Record<OnsetHorizon, LightGbmBooster>;
  const xgboost = {} as Record<OnsetHorizon, XgbBooster>;
  for (const modelName of ONSET_MODEL_NAMES) {
    for (const rawHorizon of manifest.horizons_minutes) {
      const horizon = assertHorizon(rawHorizon, 'Manifest');
      const entry = manifest.models[modelName].horizons[String(horizon)];
      const text = textFor(entry.model_file);
      if (modelName === 'lightgbm') {
        const booster = parseLightGbmModel(text);
        validateFeatureNames(booster.featureNames, expected, `${entry.model_file}`);
        lightgbm[horizon] = booster;
      } else {
        const booster = parseXgbModel(text);
        validateFeatureNames(booster.featureNames, expected, `${entry.model_file}`);
        xgboost[horizon] = booster;
      }
    }
  }
  for (const horizon of ONSET_HORIZONS) {
    if (!lightgbm[horizon] || !xgboost[horizon]) throw new Error(`Substurm-Onset-Modell für Horizont ${horizon} fehlt.`);
  }
  return {
    manifest,
    featureColumns: expected,
    lightgbm,
    xgboost,
  };
}

/** Run all six boosters on one 99-feature vector (float32 like the Python inference path). */
export function predictOnsetModels(models: OnsetModelSet, features: readonly number[]): OnsetModelPredictions {
  if (features.length !== models.featureColumns.length) {
    throw new Error(`Feature-Vektor hat ${features.length} Werte, erwartet ${models.featureColumns.length}.`);
  }
  const x = features.map((value) => (Number.isFinite(value) ? Math.fround(value) : Number.NaN));
  const result = {} as OnsetModelPredictions;
  for (const modelName of ONSET_MODEL_NAMES) {
    const byHorizon = {} as Record<OnsetHorizon, OnsetPredictionCell>;
    for (const horizon of ONSET_HORIZONS) {
      const entry = models.manifest.models[modelName].horizons[String(horizon)];
      const raw = modelName === 'lightgbm' ? evaluateLightGbm(models.lightgbm[horizon], x) : evaluateXgb(models.xgboost[horizon], x);
      const probability = applyOnsetCalibrator(raw, entry.calibration.calibrator);
      if (!Number.isFinite(probability)) {
        throw new Error(`Substurm-Onset-Modell lieferte keine endliche Wahrscheinlichkeit (${modelName}/h${horizon}).`);
      }
      byHorizon[horizon] = {
        raw,
        probability: Math.max(0, Math.min(1, probability)),
        thresholds: entry.thresholds,
      };
    }
    result[assertModelName(modelName, 'Modellliste')] = byHorizon;
  }
  return result;
}

async function fetchText(url: string, fetchImpl: typeof fetch): Promise<string> {
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} für ${url}`);
  return response.text();
}

/**
 * Fetch `live_models.json` and the six boosters relative to `baseUrl`, then validate and
 * parse them. The base URL normally is `new URL('models/substorm-onset/', document.baseURI)`.
 */
export async function loadSubstormOnsetModels(baseUrl: string, fetchImpl: typeof fetch = fetch): Promise<OnsetModelSet> {
  const directory = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const manifestUrl = new URL('live_models.json', directory).href;
  const manifestText = await fetchText(manifestUrl, fetchImpl);
  const preview = parseOnsetManifest(manifestText);
  const fileNames = new Set<string>();
  for (const modelName of ONSET_MODEL_NAMES) {
    for (const horizon of ONSET_HORIZONS) {
      fileNames.add(preview.models[modelName].horizons[String(horizon)].model_file);
    }
  }
  const entries = await Promise.all(
    [...fileNames].map(async (fileName) => {
      const url = new URL(fileName, directory).href;
      return [fileName, await fetchText(url, fetchImpl)] as const;
    }),
  );
  return parseOnsetModelBundle(manifestText, new Map(entries));
}
